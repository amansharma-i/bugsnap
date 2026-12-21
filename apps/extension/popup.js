// BugSnap MV3 Popup Controller — explicit consent + authorized-origin check

const apiUrlEl = document.getElementById('apiUrl');
const apiKeyEl = document.getElementById('apiKey');
const allowedOriginsEl = document.getElementById('allowedOrigins');
const consentEl = document.getElementById('consentCheck');
const startBtn = document.getElementById('startBtn');
const stopBtn = document.getElementById('stopBtn');
const statusBox = document.getElementById('statusBox');
const errorBox = document.getElementById('errorBox');

function setStatus(text, isOk = false) {
  statusBox.textContent = `Status: ${text}`;
  statusBox.className = isOk ? 'status ok' : 'status';
}

function setError(text) {
  errorBox.textContent = text || '';
}

async function restore() {
  const saved = await chrome.storage.local.get(['apiUrl', 'apiKey', 'allowedOrigins', 'recording']);
  if (saved.apiUrl) apiUrlEl.value = saved.apiUrl;
  if (saved.apiKey) apiKeyEl.value = saved.apiKey;
  if (saved.allowedOrigins) allowedOriginsEl.value = saved.allowedOrigins;
  if (saved.recording) {
    startBtn.disabled = true;
    stopBtn.disabled = false;
    setStatus('recording (active tab)', true);
  }
}

startBtn.addEventListener('click', async () => {
  setError('');
  if (!consentEl.checked) {
    setError('Explicit consent confirmation is required before recording.');
    return;
  }
  const apiUrl = apiUrlEl.value.trim().replace(/\/+$/, '');
  const apiKey = apiKeyEl.value.trim();
  const allowedList = allowedOriginsEl.value
    .split(',')
    .map((s) => s.trim().toLowerCase().replace(/\/+$/, ''))
    .filter(Boolean);

  if (!apiKey.startsWith('bsk_')) {
    setError('Enter a valid BugSnap ingestion API key (starts with bsk_).');
    return;
  }

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !tab.url) {
    setError('No active browser tab found.');
    return;
  }

  let tabOrigin = '';
  try {
    tabOrigin = new URL(tab.url).origin.toLowerCase();
  } catch {
    setError('Cannot record internal browser pages.');
    return;
  }

  if (!allowedList.includes(tabOrigin)) {
    setError(`Origin ${tabOrigin} is NOT in your authorized allowlist.`);
    return;
  }

  await chrome.storage.local.set({
    apiUrl,
    apiKey,
    allowedOrigins: allowedOriginsEl.value.trim(),
    recording: true,
    activeTabId: tab.id,
  });

  await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: (cfg) => {
      if (window.__bugsnapExtRecorder) return;
      const events = [];
      const startedAt = Date.now();
      const sessionId = `ext_${Math.random().toString(36).slice(2, 12)}${Date.now().toString(36)}`;
      const redact = (s) =>
        String(s || '')
          .replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, '[REDACTED_JWT]')
          .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/-]{8,}=*/gi, '$1 [REDACTED_TOKEN]')
          .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[REDACTED_EMAIL]');

      events.push({
        eventId: `evt_${Date.now()}_0`,
        type: 'meta',
        timestamp: startedAt,
        url: location.href,
        message: 'Extension recording initialized with explicit consent',
      });

      const onClick = (e) => {
        const el = e.target;
        events.push({
          eventId: `evt_${Date.now()}_${events.length}`,
          type: 'click',
          timestamp: Date.now(),
          url: location.href,
          selector: el?.tagName?.toLowerCase() + (el?.id ? `#${el.id}` : ''),
          x: Math.round(e.clientX),
          y: Math.round(e.clientY),
        });
      };

      const onInput = (e) => {
        const el = e.target;
        events.push({
          eventId: `evt_${Date.now()}_${events.length}`,
          type: 'input_masked',
          timestamp: Date.now(),
          url: location.href,
          selector: el?.tagName?.toLowerCase() + (el?.name ? `[name="${el.name}"]` : ''),
          data: { masked: true, length: (el?.value || '').length },
        });
      };

      const onError = (e) => {
        events.push({
          eventId: `evt_${Date.now()}_${events.length}`,
          type: 'runtime_error',
          timestamp: Date.now(),
          url: location.href,
          level: 'error',
          message: redact(e.message || 'Runtime error'),
          stack: redact(e.error?.stack || ''),
        });
      };

      document.addEventListener('click', onClick, true);
      document.addEventListener('input', onInput, true);
      window.addEventListener('error', onError);

      window.__bugsnapExtRecorder = {
        stopAndUpload: async () => {
          document.removeEventListener('click', onClick, true);
          document.removeEventListener('input', onInput, true);
          window.removeEventListener('error', onError);
          delete window.__bugsnapExtRecorder;

          const body = {
            sessionId,
            idempotencyKey: `${sessionId}:0:ext`,
            sequenceNumber: 0,
            consentGranted: true,
            consentPolicyVersion: '1.0',
            source: 'extension',
            startedAt,
            endedAt: Date.now(),
            status: 'completed',
            pageUrl: location.href,
            pageTitle: redact(document.title),
            viewportWidth: window.innerWidth,
            viewportHeight: window.innerHeight,
            events: events.slice(0, 250),
          };

          const res = await fetch(`${cfg.apiUrl}/api/v1/ingest/batches`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Bugsnap-Key': cfg.apiKey,
            },
            body: JSON.stringify(body),
          });
          if (!res.ok) {
            throw new Error(`Upload failed (HTTP ${res.status})`);
          }
          return res.json();
        },
      };
    },
    args: [{ apiUrl, apiKey }],
  });

  startBtn.disabled = true;
  stopBtn.disabled = false;
  setStatus(`recording ${tabOrigin}`, true);
});

stopBtn.addEventListener('click', async () => {
  setError('');
  const saved = await chrome.storage.local.get(['activeTabId']);
  if (!saved.activeTabId) {
    await chrome.storage.local.set({ recording: false });
    startBtn.disabled = false;
    stopBtn.disabled = true;
    setStatus('idle');
    return;
  }

  setStatus('uploading batch…');
  try {
    const [result] = await chrome.scripting.executeScript({
      target: { tabId: saved.activeTabId },
      func: async () => {
        if (!window.__bugsnapExtRecorder) return { ok: false, error: 'Recorder not active on this tab' };
        try {
          const ack = await window.__bugsnapExtRecorder.stopAndUpload();
          return { ok: true, ack };
        } catch (err) {
          return { ok: false, error: err?.message || 'Upload error' };
        }
      },
    });
    await chrome.storage.local.set({ recording: false });
    startBtn.disabled = false;
    stopBtn.disabled = true;

    if (result?.result?.ok) {
      setStatus('uploaded successfully', true);
    } else {
      setStatus('idle');
      setError(result?.result?.error || 'Could not upload session');
    }
  } catch (err) {
    setStatus('idle');
    setError(err?.message || 'Upload failed');
    await chrome.storage.local.set({ recording: false });
    startBtn.disabled = false;
    stopBtn.disabled = true;
  }
});

void restore();
