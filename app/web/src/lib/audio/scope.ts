// Recent history of the detector's scope trace and picks, for the live view in
// Settings. Plain (non-reactive) arrays: the view redraws them on animation frames.

import type { DetectorEvent, ScopeChunk } from './types';

/** Points kept: 4096 x 5 ms is about 20 s. */
export const SCOPE_CAP = 4096;

export type MarkKind = 'onset' | 'note' | 'repeat' | 'unpitched';

export interface ScopeMark {
  /** Device frame of the pick. */
  frame: number;
  kind: MarkKind;
  midi: number;
  /** True for a note found by the pitch-change safety net (no pick). */
  noPick: boolean;
}

export const scope = {
  hopFrames: 0,
  /** Index one past the newest point (points are numbered from stream start). */
  end: 0,
  level: new Float32Array(SCOPE_CAP),
  onset: new Float32Array(SCOPE_CAP),
  flags: new Uint32Array(SCOPE_CAP),
  marks: [] as ScopeMark[],
  /** performance.now() when clipping was last seen. */
  lastClipMs: Number.NEGATIVE_INFINITY,
};

export function resetScope() {
  scope.hopFrames = 0;
  scope.end = 0;
  scope.marks = [];
  scope.lastClipMs = Number.NEGATIVE_INFINITY;
}

export function addScopeChunk(c: ScopeChunk) {
  scope.hopFrames = c.hopFrames;
  for (let k = 0; k < c.level.length; k++) {
    const i = (c.first + k) % SCOPE_CAP;
    scope.level[i] = c.level[k];
    scope.onset[i] = c.onset[k];
    scope.flags[i] = c.flags[k];
    if (c.flags[k] & 1) scope.lastClipMs = performance.now();
  }
  scope.end = Math.max(scope.end, c.first + c.level.length);
}

export function addScopeEvent(e: DetectorEvent) {
  if (e.kind === 'pitch') return;
  const marks = scope.marks;
  // A pick's Onset is followed by its outcome with the same frame: replace it.
  let same: ScopeMark | undefined;
  for (let i = marks.length - 1; i >= 0 && i >= marks.length - 8; i--) {
    if (marks[i].frame === e.onsetFrame && marks[i].kind === 'onset') same = marks[i];
  }
  if (same && e.kind !== 'onset') {
    same.kind = e.kind;
    same.midi = e.midi;
    return;
  }
  marks.push({ frame: e.onsetFrame, kind: e.kind, midi: e.midi, noPick: e.kind === 'note' });
  if (marks.length > 200) marks.splice(0, marks.length - 200);
}
