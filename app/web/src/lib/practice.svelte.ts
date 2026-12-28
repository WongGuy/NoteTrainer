// The Chord Tones drill: a root and its tones, asked in order. Each instrument
// has its own roots and tones, and its answers are kept apart.

import { DrillEngine, orderedIntervals } from './drill';
import { DrillSession } from './session.svelte';
import { audio } from './audio/engine.svelte';
import { drillSettings, instrument, updateInstrument } from './settings.svelte';
import { queueAttempt, queueSegment } from './sync';
import type { DrillConfig } from '../../../shared/types';

export const chords = new DrillSession(
  () =>
    new DrillEngine(drillSettings().drill, {
      source: audio.info?.kind ?? 'browser',
      instrument: instrument(),
      onAttempt: queueAttempt,
      onSegment: queueSegment,
    }),
);

/** What the Chord Tones page shows. */
export const practice = chords.view;

/** Start a session, or resume one cut short by lost audio. */
export function startOrResume() {
  if (practice.started) {
    if (practice.paused) chords.togglePause();
    return;
  }
  chords.engine.setConfig(drillSettings().drill, performance.now()); // fresh queue and segment
  chords.resetSession();
  chords.start();
}

/** End the session (from the pause screen). Its numbers stay up until the next one starts. */
export function endSession() {
  chords.end();
}

export function setDrill(drill: DrillConfig) {
  updateInstrument({ drill });
  chords.engine.setConfig(drill, performance.now());
  chords.refresh();
}

/** Pick up drill changes made elsewhere (another device, after sign-in). */
export function syncDrillFromSettings() {
  const e = chords.engine;
  const want = drillSettings().drill;
  const norm = (d: DrillConfig) =>
    JSON.stringify({ roots: [...d.roots].sort(), intervals: orderedIntervals(d.intervals), order: d.order ?? 'ascending' });
  if (norm(e.drill) !== norm(want)) {
    e.setConfig(want, performance.now());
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
  chords.engine.setInstrument(instrument());
  syncDrillFromSettings();
  chords.resetSession();
}

/** The instrument changed: its own roots, tones, session and records from here on. */
export function chordsInstrumentChanged() {
  if (!chords.hasEngine || chords.engine.instrument === instrument()) return;
  chords.suspend();
  chords.engine.setInstrument(instrument());
  chords.engine.setConfig(drillSettings().drill, performance.now());
  chords.resetSession();
}
