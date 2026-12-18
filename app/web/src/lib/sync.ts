// Outbox for practice records: saved locally first, then sent to the server in
// batches. Records have client-made ids, so re-sending after a failure is harmless.

import { api, ApiError } from './api';
import type { AttemptRecord, DrillMode, SegmentRecord } from '../../../shared/types';
import type { InstrumentId } from '../../../shared/instruments';

interface Outbox {
  segments: SegmentRecord[];
  attempts: AttemptRecord[];
}

const BATCH = 150;
let user = '';
let timer: ReturnType<typeof setInterval> | null = null;
let flushing = false;

const key = () => `nt.outbox.${user}`;

function read(): Outbox {
  try {
    return JSON.parse(localStorage.getItem(key()) ?? '') as Outbox;
  } catch {
    return { segments: [], attempts: [] };
  }
}

function write(o: Outbox) {
  localStorage.setItem(key(), JSON.stringify(o));
}

export function queueSegment(s: SegmentRecord) {
  if (!user) return; // guest: answers only, kept for this browser session
  const o = read();
  o.segments.push(s);
  write(o);
}

export function queueAttempt(a: AttemptRecord) {
  if (!user) {
    keepGuestAttempt(a);
    return;
  }
  const o = read();
  o.attempts.push(a);
  write(o);
}

export function pendingCount(): number {
  const o = read();
  return o.segments.length + o.attempts.length;
}

export async function flush(keepalive = false): Promise<void> {
  if (flushing || !user) return;
  flushing = true;
  try {
    for (;;) {
      const o = read();
      if (!o.segments.length && !o.attempts.length) return;
      const segments = o.segments.slice(0, BATCH);
      const attempts = o.attempts.slice(0, BATCH - segments.length);
      await api('POST', '/api/sync', { segments, attempts }, keepalive);
      // Remove exactly what was sent; new records may have arrived meanwhile.
      const now = read();
      const sentS = new Set(segments.map((s) => s.id));
      const sentA = new Set(attempts.map((a) => a.id));
      write({
        segments: now.segments.filter((s) => !sentS.has(s.id)),
        attempts: now.attempts.filter((a) => !sentA.has(a.id)),
      });
      if (keepalive) return;
    }
  } catch (e) {
    if (!(e instanceof ApiError)) throw e;
    // Offline or signed out: keep the records and try again later.
  } finally {
    flushing = false;
  }
}

/** Start syncing for a signed-in user (records are kept per user on this computer). */
export function startSync(username: string) {
  user = username;
  if (!timer) {
    timer = setInterval(() => void flush(), 5000);
    addEventListener('pagehide', () => void flush(true));
    addEventListener('online', () => void flush());
  }
  void flush();
}

export function stopSync() {
  user = '';
}

/** Drop a user's unsent records (after their account is reset). */
export function discardOutbox(username: string) {
  localStorage.removeItem(`nt.outbox.${username}`);
}

// Guest mode: answers never leave the page. They live in sessionStorage, so they
// survive a reload but are wiped when the tab or browser closes (and on sign-in).

const GUEST_KEY = 'nt.guest.attempts';

function keepGuestAttempt(a: AttemptRecord) {
  const all = guestAttempts();
  all.push(a);
  try {
    sessionStorage.setItem(GUEST_KEY, JSON.stringify(all));
  } catch {
    // storage full: stats for this session stop growing, practice carries on
  }
}

export function guestAttempts(): AttemptRecord[] {
  try {
    return JSON.parse(sessionStorage.getItem(GUEST_KEY) ?? '[]') as AttemptRecord[];
  } catch {
    return [];
  }
}

export function clearGuestAttempts() {
  sessionStorage.removeItem(GUEST_KEY);
}

/** Forget one drill's guest answers on one instrument, keeping the others'. */
export function clearGuestMode(mode: DrillMode, instrument: InstrumentId) {
  const keep = guestAttempts().filter((a) => a.mode !== mode || (a.instrument ?? 'guitar') !== instrument);
  if (keep.length) sessionStorage.setItem(GUEST_KEY, JSON.stringify(keep));
  else sessionStorage.removeItem(GUEST_KEY);
}
