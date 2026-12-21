import {
  LIMITS,
  RecordingEventInput,
  redactObject,
  redactText,
  sanitizeUrlForTelemetry,
} from '@bugsnap/shared';
import {
  captureSanitizedDom,
  getElementSelector,
  shouldMaskElement,
} from './privacy.js';

export type BugsnapState = 'idle' | 'recording' | 'paused' | 'stopped';

export interface BugsnapSdkConfig {
  endpoint: string;
  apiKey: string;
  consentGranted: boolean;
  consentPolicyVersion?: string;
  source?: 'sdk' | 'extension';
  samplingRate?: number; // 0.01 - 1.0
  flushIntervalMs?: number;
  maxBatchEvents?: number;
  maxBatchBytes?: number;
  maxBufferEvents?: number;
  maxBufferBytes?: number;
  maxSessionDurationMs?: number;
  maxRetries?: number;
  sessionTags?: string[];
  fetchImpl?: typeof fetch;
  onStatusChange?: (state: BugsnapState, meta: { sessionId: string | null; queued: number }) => void;
  onError?: (err: Error) => void;
  onUploadAck?: (ack: { batchId: string; sequenceNumber: number; acceptedEvents: number }) => void;
  autoCaptureConsole?: boolean;
  autoCaptureErrors?: boolean;
  autoCaptureNetworkMeta?: boolean;
}

interface PendingBatch {
  sessionId: string;
  idempotencyKey: string;
  sequenceNumber: number;
  payloadJson: string;
  byteLength: number;
  attempts: number;
}

function randomId(prefix: string): string {
  const bytes = new Uint8Array(12);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}_${hex}`;
}

function estimateBytes(str: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str).byteLength;
  }
  return str.length * 2;
}

export class BugsnapRecorder {
  private readonly config: Required<
    Pick<
      BugsnapSdkConfig,
      | 'endpoint'
      | 'apiKey'
      | 'consentPolicyVersion'
      | 'source'
      | 'samplingRate'
      | 'flushIntervalMs'
      | 'maxBatchEvents'
      | 'maxBatchBytes'
      | 'maxBufferEvents'
      | 'maxBufferBytes'
      | 'maxSessionDurationMs'
      | 'maxRetries'
      | 'autoCaptureConsole'
      | 'autoCaptureErrors'
      | 'autoCaptureNetworkMeta'
    >
  > &
    BugsnapSdkConfig;

  private state: BugsnapState = 'idle';
  private consentGranted: boolean;
  private sessionId: string | null = null;
  private startedAt = 0;
  private sequenceNumber = 0;
  private eventBuffer: RecordingEventInput[] = [];
  private bufferBytes = 0;
  private retryQueue: PendingBatch[] = [];
  private flushTimer: ReturnType<typeof setInterval> | null = null;
  private expiryTimer: ReturnType<typeof setTimeout> | null = null;
  private isFlushing = false;
  private cleanupFns: Array<() => void> = [];
  private readonly storageKey = 'bugsnap_pending_batches_v1';

  constructor(config: BugsnapSdkConfig) {
    if (!config.endpoint || !config.apiKey) {
      throw new Error('BUGSNAP SDK requires explicit endpoint and apiKey');
    }
    this.consentGranted = Boolean(config.consentGranted);
    this.config = {
      ...config,
      endpoint: config.endpoint.replace(/\/+$/, ''),
      consentPolicyVersion: config.consentPolicyVersion ?? '1.0',
      source: config.source ?? 'sdk',
      samplingRate: Math.min(1, Math.max(0.01, config.samplingRate ?? 1)),
      flushIntervalMs: config.flushIntervalMs ?? 4000,
      maxBatchEvents: Math.min(config.maxBatchEvents ?? 50, LIMITS.MAX_EVENTS_PER_BATCH),
      maxBatchBytes: Math.min(config.maxBatchBytes ?? 512 * 1024, LIMITS.MAX_BATCH_BYTES),
      maxBufferEvents: Math.min(config.maxBufferEvents ?? LIMITS.SDK_MAX_BUFFER_EVENTS, LIMITS.SDK_MAX_BUFFER_EVENTS),
      maxBufferBytes: Math.min(config.maxBufferBytes ?? LIMITS.SDK_MAX_BUFFER_BYTES, LIMITS.SDK_MAX_BUFFER_BYTES),
      maxSessionDurationMs: Math.min(config.maxSessionDurationMs ?? 30 * 60 * 1000, LIMITS.MAX_SESSION_DURATION_MS),
      maxRetries: Math.min(Math.max(config.maxRetries ?? 4, 0), 8),
      autoCaptureConsole: config.autoCaptureConsole ?? true,
      autoCaptureErrors: config.autoCaptureErrors ?? true,
      autoCaptureNetworkMeta: config.autoCaptureNetworkMeta ?? false,
    };
  }

  public getState(): BugsnapState {
    return this.state;
  }

  public getSessionId(): string | null {
    return this.sessionId;
  }

  public getBufferedCount(): number {
    return this.eventBuffer.length;
  }

  public setConsent(granted: boolean): void {
    this.consentGranted = granted;
    if (!granted && this.state === 'recording') {
      this.stop({ flush: false });
      this.eventBuffer = [];
      this.bufferBytes = 0;
      this.retryQueue = [];
      this.clearPersistedBatches();
    }
  }

  public start(): boolean {
    if (!this.consentGranted) {
      this.reportError(new Error('Recording refused: explicit user consent has not been granted.'));
      return false;
    }
    if (this.state === 'recording') return true;
    if (this.state === 'paused') {
      this.resume();
      return true;
    }

    // Sampling decision
    if (Math.random() > this.config.samplingRate) {
      this.state = 'stopped';
      this.emitStatus();
      return false;
    }

    this.restorePersistedBatches();
    this.sessionId = randomId('sess');
    this.startedAt = Date.now();
    this.sequenceNumber = 0;
    this.state = 'recording';

    this.captureEvent({
      eventId: randomId('evt'),
      type: 'meta',
      timestamp: this.startedAt,
      url: typeof location !== 'undefined' ? sanitizeUrlForTelemetry(location.href) : 'about:blank',
      viewportWidth: typeof window !== 'undefined' ? window.innerWidth : 1280,
      viewportHeight: typeof window !== 'undefined' ? window.innerHeight : 720,
      message: 'Session recording initialized with explicit consent',
      data: {
        consentPolicyVersion: this.config.consentPolicyVersion,
        source: this.config.source,
      },
    });

    if (typeof document !== 'undefined' && document.body) {
      const snapshot = captureSanitizedDom(document.body, 220);
      this.captureEvent({
        eventId: randomId('evt'),
        type: 'full_snapshot',
        timestamp: Date.now(),
        url: sanitizeUrlForTelemetry(location.href),
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        data: { dom: snapshot },
      });
    }

    this.attachListeners();
    this.flushTimer = setInterval(() => {
      void this.flush();
    }, this.config.flushIntervalMs);

    this.expiryTimer = setTimeout(() => {
      void this.stop({ flush: true });
    }, this.config.maxSessionDurationMs);

    this.emitStatus();
    return true;
  }

  public pause(): void {
    if (this.state !== 'recording') return;
    this.state = 'paused';
    this.emitStatus();
    void this.flush('paused');
  }

  public resume(): void {
    if (!this.consentGranted || this.state !== 'paused') return;
    this.state = 'recording';
    this.emitStatus();
  }

  public async stop(options?: { flush?: boolean }): Promise<void> {
    if (this.state === 'idle' || this.state === 'stopped') return;
    this.detachListeners();
    if (this.flushTimer) {
      clearInterval(this.flushTimer);
      this.flushTimer = null;
    }
    if (this.expiryTimer) {
      clearTimeout(this.expiryTimer);
      this.expiryTimer = null;
    }
    this.state = 'stopped';
    this.emitStatus();
    if (options?.flush !== false) {
      await this.flush('completed');
    }
  }

  public destroy(): void {
    void this.stop({ flush: false });
    this.eventBuffer = [];
    this.bufferBytes = 0;
  }

  public captureCustomEvent(name: string, payload?: Record<string, unknown>): void {
    if (this.state !== 'recording' || !this.consentGranted) return;
    this.captureEvent({
      eventId: randomId('evt'),
      type: 'custom',
      timestamp: Date.now(),
      url: typeof location !== 'undefined' ? sanitizeUrlForTelemetry(location.href) : undefined,
      message: redactText(name).slice(0, 200),
      data: payload ? (redactObject(payload) as Record<string, unknown>) : undefined,
    });
  }

  public captureEvent(raw: RecordingEventInput): boolean {
    if (this.state !== 'recording' || !this.consentGranted) return false;

    const sanitized: RecordingEventInput = {
      ...raw,
      url: raw.url ? sanitizeUrlForTelemetry(raw.url).slice(0, 1024) : undefined,
      message: raw.message ? redactText(raw.message).slice(0, 4000) : undefined,
      stack: raw.stack ? redactText(raw.stack).slice(0, 8000) : undefined,
      data: raw.data ? (redactObject(raw.data) as Record<string, unknown>) : undefined,
    };

    const json = JSON.stringify(sanitized);
    const bytes = estimateBytes(json);
    if (bytes > LIMITS.MAX_EVENT_PAYLOAD_BYTES) {
      this.reportError(new Error(`Dropped oversized recording event (${bytes} bytes)`));
      return false;
    }

    // Enforce bounded buffer (drop oldest non-error event if full)
    while (
      this.eventBuffer.length >= this.config.maxBufferEvents ||
      this.bufferBytes + bytes > this.config.maxBufferBytes
    ) {
      const idx = this.eventBuffer.findIndex(
        (e) => e.type !== 'runtime_error' && e.type !== 'console_error' && e.type !== 'unhandled_rejection'
      );
      const dropIndex = idx >= 0 ? idx : 0;
      const dropped = this.eventBuffer.splice(dropIndex, 1)[0];
      if (!dropped) break;
      this.bufferBytes = Math.max(0, this.bufferBytes - estimateBytes(JSON.stringify(dropped)));
    }

    this.eventBuffer.push(sanitized);
    this.bufferBytes += bytes;

    if (
      this.eventBuffer.length >= this.config.maxBatchEvents ||
      this.bufferBytes >= this.config.maxBatchBytes
    ) {
      void this.flush();
    }
    return true;
  }

  public async flush(statusOverride?: 'active' | 'paused' | 'completed'): Promise<void> {
    if (!this.consentGranted || !this.sessionId) return;
    if (this.isFlushing) return;
    this.isFlushing = true;

    try {
      // 1. Drain any previously failed retry batches first
      await this.drainRetryQueue();

      // 2. Package buffered events into bounded batches
      while (this.eventBuffer.length > 0) {
        const chunk: RecordingEventInput[] = [];
        let chunkBytes = 0;

        while (this.eventBuffer.length > 0 && chunk.length < this.config.maxBatchEvents) {
          const next = this.eventBuffer[0]!;
          const size = estimateBytes(JSON.stringify(next));
          if (chunk.length > 0 && chunkBytes + size > this.config.maxBatchBytes - 2048) {
            break;
          }
          chunk.push(this.eventBuffer.shift()!);
          chunkBytes += size;
          this.bufferBytes = Math.max(0, this.bufferBytes - size);
        }

        const seq = this.sequenceNumber++;
        const idempotencyKey = `${this.sessionId}:${seq}:${chunk[0]?.eventId ?? 'batch'}`;
        const batchPayload = {
          sessionId: this.sessionId,
          idempotencyKey,
          sequenceNumber: seq,
          consentGranted: true as const,
          consentPolicyVersion: this.config.consentPolicyVersion,
          source: this.config.source,
          startedAt: this.startedAt,
          endedAt: statusOverride === 'completed' ? Date.now() : undefined,
          status: statusOverride ?? (this.state === 'paused' ? 'paused' : this.state === 'stopped' ? 'completed' : 'active'),
          pageUrl: typeof location !== 'undefined' ? sanitizeUrlForTelemetry(location.href) : 'https://localhost',
          pageTitle: typeof document !== 'undefined' ? redactText(document.title).slice(0, 200) : undefined,
          userAgent: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 300) : undefined,
          viewportWidth: typeof window !== 'undefined' ? window.innerWidth : 1280,
          viewportHeight: typeof window !== 'undefined' ? window.innerHeight : 720,
          sessionTags: this.config.sessionTags,
          events: chunk,
        };

        const payloadJson = JSON.stringify(batchPayload);
        const batch: PendingBatch = {
          sessionId: this.sessionId,
          idempotencyKey,
          sequenceNumber: seq,
          payloadJson,
          byteLength: estimateBytes(payloadJson),
          attempts: 0,
        };

        const ok = await this.sendBatch(batch);
        if (!ok) {
          this.enqueueRetry(batch);
          break;
        }
      }
    } finally {
      this.isFlushing = false;
      this.emitStatus();
    }
  }

  private async sendBatch(batch: PendingBatch): Promise<boolean> {
    const fetchFn = this.config.fetchImpl ?? globalThis.fetch;
    if (!fetchFn) return false;

    const url = `${this.config.endpoint}/api/v1/ingest/batches`;
    let attempt = 0;

    while (attempt <= this.config.maxRetries) {
      attempt++;
      batch.attempts = attempt;
      try {
        const res = await fetchFn(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Bugsnap-Key': this.config.apiKey,
            'X-Idempotency-Key': batch.idempotencyKey,
          },
          body: batch.payloadJson,
          keepalive: batch.byteLength < 60_000,
        });

        if (res.ok) {
          const json = (await res.json()) as {
            ok?: boolean;
            data?: { batchId: string; sequenceNumber: number; acceptedEvents: number };
          };
          if (json?.data) {
            this.config.onUploadAck?.(json.data);
          }
          return true;
        }

        // Do not retry non-retryable client errors (400, 401, 403, 413)
        if (res.status !== 429 && res.status < 500) {
          this.reportError(new Error(`BUGSNAP ingestion rejected batch (HTTP ${res.status})`));
          return true; // Drop permanently to avoid poison-pill retries
        }
      } catch (err) {
        if (attempt > this.config.maxRetries) {
          this.reportError(err instanceof Error ? err : new Error('Network error uploading batch'));
          return false;
        }
      }

      if (attempt <= this.config.maxRetries) {
        const baseDelay = Math.min(1000 * Math.pow(2, attempt - 1), 8000);
        const jitter = Math.floor(Math.random() * 250);
        await new Promise((resolve) => setTimeout(resolve, baseDelay + jitter));
      }
    }
    return false;
  }

  private enqueueRetry(batch: PendingBatch): void {
    // Bounded retry queue (max 10 batches)
    if (this.retryQueue.length >= 10) {
      this.retryQueue.shift();
    }
    this.retryQueue.push(batch);
    this.persistBatches();
  }

  private async drainRetryQueue(): Promise<void> {
    while (this.retryQueue.length > 0) {
      const next = this.retryQueue[0]!;
      const ok = await this.sendBatch(next);
      if (!ok) {
        this.persistBatches();
        return;
      }
      this.retryQueue.shift();
    }
    this.clearPersistedBatches();
  }

  private persistBatches(): void {
    try {
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.setItem(this.storageKey, JSON.stringify(this.retryQueue.slice(-5)));
      }
    } catch {
      // Storage quota errors ignored gracefully
    }
  }

  private restorePersistedBatches(): void {
    try {
      if (typeof sessionStorage !== 'undefined') {
        const raw = sessionStorage.getItem(this.storageKey);
        if (raw) {
          const parsed = JSON.parse(raw) as PendingBatch[];
          if (Array.isArray(parsed)) {
            this.retryQueue = parsed.slice(0, 5);
          }
        }
      }
    } catch {
      this.retryQueue = [];
    }
  }

  private clearPersistedBatches(): void {
    try {
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.removeItem(this.storageKey);
      }
    } catch {
      // ignore
    }
  }

  private attachListeners(): void {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    const onClick = (e: MouseEvent) => {
      const target = e.target as Element | null;
      if (!target) return;
      this.captureEvent({
        eventId: randomId('evt'),
        type: 'click',
        timestamp: Date.now(),
        url: location.href,
        selector: getElementSelector(target),
        x: Math.round(e.clientX),
        y: Math.round(e.clientY),
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        data: {
          tag: target.tagName.toLowerCase(),
          label: shouldMaskElement(target)
            ? '[MASKED]'
            : redactText((target.textContent ?? '').trim()).slice(0, 80),
        },
      });
    };

    const onInput = (e: Event) => {
      const target = e.target as HTMLInputElement | null;
      if (!target) return;
      const masked = shouldMaskElement(target);
      this.captureEvent({
        eventId: randomId('evt'),
        type: 'input_masked',
        timestamp: Date.now(),
        url: location.href,
        selector: getElementSelector(target),
        data: {
          masked: true,
          fieldType: target.getAttribute('type') ?? target.tagName.toLowerCase(),
          length: typeof target.value === 'string' ? target.value.length : 0,
          reason: masked ? 'sensitive_field' : 'privacy_default',
        },
      });
    };

    let scrollTimer: ReturnType<typeof setTimeout> | null = null;
    const onScroll = () => {
      if (scrollTimer) return;
      scrollTimer = setTimeout(() => {
        scrollTimer = null;
        this.captureEvent({
          eventId: randomId('evt'),
          type: 'scroll',
          timestamp: Date.now(),
          url: location.href,
          x: Math.round(window.scrollX),
          y: Math.round(window.scrollY),
        });
      }, 250);
    };

    const onNav = () => {
      this.captureEvent({
        eventId: randomId('evt'),
        type: 'navigation',
        timestamp: Date.now(),
        url: location.href,
        message: `Navigated to ${sanitizeUrlForTelemetry(location.href)}`,
      });
    };

    const onPageHide = () => {
      void this.flush('completed');
    };

    document.addEventListener('click', onClick, true);
    document.addEventListener('input', onInput, true);
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('popstate', onNav);
    window.addEventListener('hashchange', onNav);
    window.addEventListener('pagehide', onPageHide);

    this.cleanupFns.push(() => {
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('input', onInput, true);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('popstate', onNav);
      window.removeEventListener('hashchange', onNav);
      window.removeEventListener('pagehide', onPageHide);
      if (scrollTimer) clearTimeout(scrollTimer);
    });

    if (this.config.autoCaptureErrors) {
      const onError = (event: ErrorEvent) => {
        this.captureEvent({
          eventId: randomId('evt'),
          type: 'runtime_error',
          timestamp: Date.now(),
          url: location.href,
          level: 'error',
          message: event.message || 'Unhandled runtime error',
          stack: event.error?.stack,
        });
      };

      const onRejection = (event: PromiseRejectionEvent) => {
        const reason = event.reason;
        const msg = reason instanceof Error ? reason.message : String(reason);
        this.captureEvent({
          eventId: randomId('evt'),
          type: 'unhandled_rejection',
          timestamp: Date.now(),
          url: location.href,
          level: 'error',
          message: msg,
          stack: reason instanceof Error ? reason.stack : undefined,
        });
      };

      window.addEventListener('error', onError);
      window.addEventListener('unhandledrejection', onRejection);
      this.cleanupFns.push(() => {
        window.removeEventListener('error', onError);
        window.removeEventListener('unhandledrejection', onRejection);
      });
    }

    if (this.config.autoCaptureConsole) {
      const levels: Array<['log' | 'warn' | 'error', 'console_log' | 'console_warn' | 'console_error']> = [
        ['log', 'console_log'],
        ['warn', 'console_warn'],
        ['error', 'console_error'],
      ];
      for (const [method, eventType] of levels) {
        const orig = console[method].bind(console);
        console[method] = (...args: unknown[]) => {
          try {
            const msg = args
              .map((a) => (typeof a === 'string' ? a : a instanceof Error ? a.message : JSON.stringify(a)))
              .join(' ')
              .slice(0, 1500);
            this.captureEvent({
              eventId: randomId('evt'),
              type: eventType,
              timestamp: Date.now(),
              url: location.href,
              level: method === 'log' ? 'info' : method,
              message: msg,
            });
          } catch {
            // never break app console
          }
          orig(...args);
        };
        this.cleanupFns.push(() => {
          console[method] = orig;
        });
      }
    }
  }

  private detachListeners(): void {
    while (this.cleanupFns.length > 0) {
      const fn = this.cleanupFns.pop();
      fn?.();
    }
  }

  private emitStatus(): void {
    this.config.onStatusChange?.(this.state, {
      sessionId: this.sessionId,
      queued: this.eventBuffer.length,
    });
  }

  private reportError(err: Error): void {
    this.config.onError?.(err);
  }
}

export * from './privacy.js';
