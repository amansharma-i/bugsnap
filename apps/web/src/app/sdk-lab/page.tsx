'use client';

import React, { useRef, useState } from 'react';
import Link from 'next/link';
import { BugsnapRecorder, BugsnapState } from '@bugsnap/sdk';
import { AppShell } from '@/components/AppShell';
import { IconCheck, IconPause, IconPlay, IconRecord, IconShield } from '@/components/icons';
import { API_BASE } from '@/lib/api';

export default function SdkLabPage() {
  const sdkRef = useRef<BugsnapRecorder | null>(null);
  const [apiKey, setApiKey] = useState('');
  const [consentGranted, setConsentGranted] = useState(false);
  const [state, setState] = useState<BugsnapState>('idle');
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [queued, setQueued] = useState(0);
  const [logs, setLogs] = useState<string[]>([]);
  const [errorMsg, setErrorMsg] = useState('');
  const [lastAck, setLastAck] = useState<{ batchId: string; acceptedEvents: number; sequenceNumber: number } | null>(null);

  function pushLog(msg: string) {
    setLogs((prev) => [`[${new Date().toLocaleTimeString()}] ${msg}`, ...prev].slice(0, 20));
  }

  function handleStart() {
    setErrorMsg('');
    if (!apiKey.trim()) {
      setErrorMsg('Paste a project ingestion API key (created in Projects) to send real batches to the API.');
      return;
    }
    const sdk = new BugsnapRecorder({
      endpoint: API_BASE,
      apiKey: apiKey.trim(),
      consentGranted,
      source: 'sdk',
      flushIntervalMs: 3000,
      maxBatchEvents: 25,
      autoCaptureConsole: true,
      autoCaptureErrors: false,
      onStatusChange: (nextState, meta) => {
        setState(nextState);
        setSessionId(meta.sessionId);
        setQueued(meta.queued);
      },
      onUploadAck: (ack) => {
        setLastAck(ack);
        pushLog(`Upload ACK seq=${ack.sequenceNumber} batch=${ack.batchId} events=${ack.acceptedEvents}`);
      },
      onError: (err) => {
        setErrorMsg(err.message);
        pushLog(`SDK Notice: ${err.message}`);
      },
    });
    sdkRef.current = sdk;
    const ok = sdk.start();
    if (ok) {
      pushLog('Recording started with explicit consentGranted=true');
    }
  }

  async function handleStop() {
    if (!sdkRef.current) return;
    await sdkRef.current.stop({ flush: true });
    pushLog('Recording stopped and final batch flushed');
  }

  function triggerCustomAction(kind: 'click' | 'error' | 'secret') {
    const sdk = sdkRef.current;
    if (!sdk || state !== 'recording') {
      setErrorMsg('Start recording first to emit live events.');
      return;
    }
    if (kind === 'click') {
      sdk.captureCustomEvent('checkout_promo_applied', { code: 'BUGSNAP25', plan: 'pro' });
      pushLog('Captured custom event: checkout_promo_applied');
    } else if (kind === 'secret') {
      sdk.captureCustomEvent('sensitive_form_attempt', {
        password: 'SuperSecretPassword!99',
        card_number: '4111 1111 1111 1111',
        note: 'Email owner@example.com Bearer supersecretjwt1234',
      });
      pushLog('Emitted sensitive payload — scrubbed INSIDE SDK before network upload');
    } else {
      sdk.captureEvent({
        eventId: `evt_lab_${Date.now()}`,
        type: 'runtime_error',
        timestamp: Date.now(),
        url: window.location.href,
        level: 'error',
        message: "TypeError: Cannot read properties of undefined (reading 'discount')",
        stack: 'TypeError: lab error\n    at applyPromo (sdk-lab.tsx:88:12)',
      });
      pushLog('Captured simulated runtime_error marker');
    }
  }

  return (
    <AppShell
      title="SDK Lab"
      subtitle="Live consent-gated browser recording powered directly by @bugsnap/sdk"
    >
      <div className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 neo-surface p-6 space-y-5">
          <h2 className="text-sm font-medium text-[#F5F3FA]">1. Initialize Recording SDK</h2>

          <div className="space-y-1.5">
            <label htmlFor="lab-key" className="text-xs text-[#A09DAC]">Project Ingestion API Key</label>
            <input
              id="lab-key"
              type="text"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="bsk_live_…"
              className="neo-input font-mono text-xs"
            />
            <p className="text-[11px] text-[#6E6B7B]">
              Create a project in <Link href="/projects" className="text-[#A78BFA] hover:underline">Projects</Link> to copy its one-time key. Add `http://localhost:3000` as an authorized origin.
            </p>
          </div>

          <label className="neo-inset p-3.5 flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={consentGranted}
              onChange={(e) => {
                setConsentGranted(e.target.checked);
                sdkRef.current?.setConsent(e.target.checked);
              }}
              className="mt-0.5 accent-[#A78BFA]"
            />
            <div className="text-xs">
              <div className="font-medium text-[#F5F3FA]">Explicit user consent granted</div>
              <div className="text-[11px] text-[#A09DAC] mt-0.5">
                SDK strictly refuses to start recording or buffer events unless consent is enabled.
              </div>
            </div>
          </label>

          {errorMsg && (
            <div className="rounded-xl bg-[#FB7185]/12 border border-[#FB7185]/35 px-3.5 py-2.5 text-xs text-[#FB7185]">
              {errorMsg}
            </div>
          )}

          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={handleStart}
              disabled={state === 'recording'}
              className="neo-btn-primary text-xs"
            >
              <IconRecord size={13} /> Start recording
            </button>
            {state === 'recording' ? (
              <button
                type="button"
                onClick={() => sdkRef.current?.pause()}
                className="neo-btn-secondary text-xs"
              >
                <IconPause size={13} /> Pause
              </button>
            ) : state === 'paused' ? (
              <button
                type="button"
                onClick={() => sdkRef.current?.resume()}
                className="neo-btn-secondary text-xs"
              >
                <IconPlay size={13} /> Resume
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => void handleStop()}
              disabled={state === 'idle' || state === 'stopped'}
              className="neo-btn-secondary text-xs"
            >
              Stop &amp; flush
            </button>
          </div>

          <div className="neo-inset p-4 space-y-2 text-xs font-mono">
            <div className="flex justify-between">
              <span className="text-[#A09DAC]">Status</span>
              <span className={state === 'recording' ? 'text-[#4ADE80]' : 'text-[#F5F3FA]'}>{state}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#A09DAC]">Session ID</span>
              <span className="text-[#F5F3FA]">{sessionId ?? '—'}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#A09DAC]">Queued Events</span>
              <span className="text-[#F5F3FA]">{queued}</span>
            </div>
            {lastAck && (
              <div className="flex items-center gap-1.5 text-[#4ADE80] pt-1">
                <IconCheck size={13} /> Last batch ACKed ({lastAck.acceptedEvents} evt)
              </div>
            )}
          </div>
        </div>

        <div className="lg:col-span-7 space-y-6">
          <div className="neo-surface p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-medium text-[#F5F3FA]">2. Interactive Masking Sandbox</h2>
              <span className="flex items-center gap-1.5 text-[11px] text-[#4ADE80]">
                <IconShield size={13} /> Sensitive fields masked locally
              </span>
            </div>
            <p className="text-xs text-[#A09DAC]">
              Interact with these inputs while recording is active. Password, card, and `[data-bugsnap-mask]` fields are never transmitted.
            </p>
            <div className="grid sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs text-[#A09DAC]">Password Input (never recorded)</label>
                <input type="password" name="demo_password" defaultValue="TopSecret123!" className="neo-input" />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs text-[#A09DAC]">Card CVC (data-bugsnap-mask)</label>
                <input type="text" name="card_cvc" data-bugsnap-mask="true" defaultValue="942" className="neo-input" />
              </div>
            </div>
            <div className="flex flex-wrap gap-2.5 pt-2">
              <button type="button" onClick={() => triggerCustomAction('click')} className="neo-btn-secondary text-xs">
                Emit custom click event
              </button>
              <button type="button" onClick={() => triggerCustomAction('secret')} className="neo-btn-secondary text-xs">
                Test secret redaction
              </button>
              <button type="button" onClick={() => triggerCustomAction('error')} className="neo-btn-secondary text-xs text-[#FB7185]">
                Trigger runtime error
              </button>
            </div>
          </div>

          <div className="neo-surface p-6 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-medium text-[#F5F3FA]">SDK Upload &amp; Event Log</h2>
              <Link href="/recordings" className="text-xs text-[#A78BFA] hover:underline">
                View recordings
              </Link>
            </div>
            <div className="neo-inset p-4 h-48 overflow-y-auto font-mono text-[11px] space-y-1.5">
              {logs.length === 0 ? (
                <div className="text-[#6E6B7B]">Events and upload acknowledgements appear here…</div>
              ) : (
                logs.map((line, i) => (
                  <div key={i} className="text-[#A09DAC]">{line}</div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
