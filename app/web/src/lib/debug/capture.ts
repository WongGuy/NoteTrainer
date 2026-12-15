// Debug capture (dev server only): open the app with ?capture and every detector
// event, drill outcome and the raw input audio are written by the dev server to
// app/debug-captures/<stamp>/. Press M to drop a "that was wrong" marker.
// Off (and tree-shaken away) in production builds.

const KEY = 'nt-capture';

function enabled(): boolean {
  if (!import.meta.env.DEV || typeof location === 'undefined') return false;
  const q = new URLSearchParams(location.search);
  if (q.has('capture')) sessionStorage.setItem(KEY, q.get('capture') === '0' ? '0' : '1');
  return sessionStorage.getItem(KEY) === '1';
}

export const capturing = enabled();

let id = '';
let lines: string[] = [];
let audioChain: Promise<unknown> = Promise.resolve();
let audioSegment = 0;

function newId() {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

/** Append one record to events.jsonl (batched, flushed every half second). */
export function capLog(type: string, data: Record<string, unknown> = {}) {
  if (!capturing) return;
  lines.push(JSON.stringify({ t: Math.round(performance.now() * 10) / 10, wall: Date.now(), type, ...data }));
}

function flush() {
  if (!lines.length) return;
  const text = lines.join('\n') + '\n';
  lines = [];
  void fetch(`/__capture/${id}/log`, { method: 'POST', body: text, keepalive: text.length < 60000 });
}

/**
 * A new audio stream started: later chunks go to audio-<n>.wav, so each file's
 * sample index lines up with that stream's detector frames.
 */
export function capAudioStart(sampleRate: number, info: Record<string, unknown>): number {
  audioSegment++;
  capLog('audio-start', { segment: audioSegment, sampleRate, ...info });
  return audioSegment;
}

/** Raw input samples (the detector's own input), posted in order. */
export function capAudio(segment: number, sampleRate: number, samples: Float32Array<ArrayBuffer>) {
  if (!capturing) return;
  audioChain = audioChain.then(() =>
    fetch(`/__capture/${id}/audio?sr=${sampleRate}&seg=${segment}`, { method: 'POST', body: samples }).catch(() => {}),
  );
}

if (capturing) {
  id = newId();
  capLog('capture-start', { url: location.href, ua: navigator.userAgent });
  setInterval(flush, 500);
  addEventListener('pagehide', flush);
  addEventListener('keydown', (e) => {
    if ((e.key === 'm' || e.key === 'M') && !(e.target instanceof HTMLInputElement)) {
      capLog('marker', { note: 'user flagged the last answer as a false error' });
      badge.textContent = '● REC  (marked)';
      setTimeout(() => (badge.textContent = '● REC  — press M to flag a false error'), 800);
    }
  });
  const badge = document.createElement('div');
  badge.textContent = '● REC  — press M to flag a false error';
  badge.style.cssText =
    'position:fixed;bottom:8px;right:8px;z-index:9999;padding:4px 8px;border-radius:6px;' +
    'background:#b00020;color:#fff;font:12px system-ui;opacity:.85;pointer-events:none';
  document.body.appendChild(badge);
  console.info(`[capture] recording to app/debug-captures/${id}/`);
}
