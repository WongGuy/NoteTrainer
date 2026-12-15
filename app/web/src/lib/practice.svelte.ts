// The Chord Tones drill: a root and its tones, asked in order.

import { DrillEngine, orderedIntervals } from './drill';
import { DrillSession } from './session.svelte';
import { audio } from './audio/engine.svelte';
import { synced, updateSynced } from './settings.svelte';
import { queueAttempt, queueSegment } from './sync';
import type { DrillConfig } from '../../../shared/types';

export const chords = new DrillSession(
  () =>
    new DrillEngine(synced.settings.drill, {
      source: audio.info?.kind ?? 'browser',
      onAttempt: queueAttempt,
      onSegment: queueSegment,
    }),
);

/** What the Chord Tones page shows. */
export const practice = chords.view;

export function setDrill(drill: DrillConfig) {
  updateSynced({ drill });
  chords.engine.setConfig(drill, performance.now());
  chords.refresh();
}

/** Pick up drill changes made elsewhere (another device, after sign-in). */
export function syncDrillFromSettings() {
  const e = chords.engine;
  const norm = (d: DrillConfig) =>
    JSON.stringify({ roots: [...d.roots].sort(), intervals: orderedIntervals(d.intervals), order: d.order ?? 'ascending' });
  if (norm(e.drill) !== norm(synced.settings.drill)) {
    e.setConfig(synced.settings.drill, performance.now());
    chords.refresh();
  }
}

/**
 * Signed in or out: answers from here on belong to the new account (or to no
 * one), so start a fresh session and records segment, and pick up its drill.
 */
export function accountChanged() {
  if (!chords.hasEngine) return;
  chords.suspend();
  chords.engine.newSegment();
  syncDrillFromSettings();
  chords.resetSession();
}
