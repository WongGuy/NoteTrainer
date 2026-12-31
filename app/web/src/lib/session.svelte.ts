// Reactive glue between a drill engine, the audio input and a drill page: what
// the stage shows, plus start, pause and auto-pause. Each drill page
// (Fretboard, Intervals, Chart) owns one session, and a session only hears notes while its
// page is open, so playing on one page never answers the other's drill.

import { itemName, type DrillEngine, type NoteOutcome, type QueueItem, type Target } from './drill';
import { audio, onDetector, setTunerMode } from './audio/engine.svelte';
import type { DetectorEvent } from './audio/types';
import { synced } from './settings.svelte';
import type { Voicing } from '../../../shared/chordShapes';
import { midiName, pcName } from '../../../shared/theory';
import { autoPauseMs } from '../../../shared/types';
import { capLog } from './debug/capture';

export interface Feedback {
  text: string;
  octave: string;
  correct: boolean;
  /** Extra word on a wrong note, e.g. "outside the box". */
  note?: string;
  /** Increments on every note, so the page can re-trigger its flash animation. */
  seq: number;
}

/** What the shared stage (DrillStage.svelte) shows. */
export interface StageView {
  started: boolean;
  paused: boolean;
  autoPaused: boolean;
  queue: QueueItem[];
  toneIdx: number;
  /** The lead note (the intervals drill's root) has been played. */
  leadPlayed: boolean;
  /** The note to play now has been missed. */
  missed: boolean;
  /** Chords drill: the strings played of the current chord, and whether it had to be shown. */
  picked: number[];
  /** Chart drill, chords: how the last one was played. */
  lastWay: Voicing | null;
  shown: boolean;
  feedback: Feedback | null;
  correct: number;
  wrong: number;
}

export interface SessionHooks {
  /** Return false to drop a detector event (e.g. a timed round is over). */
  accepts?: (ev: DetectorEvent) => boolean;
  /** Called after every right (or, in a chord, partly right) or wrong note. */
  onOutcome?: (out: NoteOutcome, ev: DetectorEvent) => void;
  /** Extra word shown with a wrong note; `lead`: the lead note was due, not the answer. */
  wrongNote?: (midi: number, target: Target, lead: boolean) => string | undefined;
}

export class DrillSession {
  view: StageView = $state({
    started: false,
    paused: true,
    autoPaused: false,
    queue: [],
    toneIdx: 0,
    leadPlayed: false,
    missed: false,
    picked: [],
    lastWay: null,
    shown: false,
    feedback: null,
    correct: 0,
    wrong: 0,
  });

  private engineRef: DrillEngine | null = null;
  private open = false;
  private seq = 0;

  constructor(
    private makeEngine: () => DrillEngine,
    private hooks: SessionHooks = {},
  ) {
    onDetector((ev) => this.onEvent(ev));
    setInterval(() => this.tick(), 100);
  }

  /** The engine, created on first use (after settings have loaded). */
  get engine(): DrillEngine {
    if (!this.engineRef) {
      this.engineRef = this.makeEngine();
      this.refresh();
    }
    return this.engineRef;
  }

  get hasEngine(): boolean {
    return this.engineRef !== null;
  }

  /** The stage is live: started, and the audio input is running. */
  get running(): boolean {
    return this.view.started && audio.status === 'running';
  }

  /** The extra word for a wrong note, if it has one. */
  wrongNote(midi: number, target: Target, lead = false): string | undefined {
    return this.hooks.wrongNote?.(midi, target, lead);
  }

  refresh() {
    const e = this.engineRef;
    if (!e) return;
    const v = this.view;
    v.paused = e.paused;
    v.autoPaused = e.autoPausedNow;
    v.queue = e.queue.map((q) => ({ ...q, tones: [...q.tones] }));
    v.toneIdx = e.toneIdx;
    v.leadPlayed = e.leadPlayed;
    v.missed = e.missed;
    v.picked = e.picks.map(([string]) => string);
    v.lastWay = e.lastWay;
    v.shown = e.shown;
    v.correct = e.session.correct;
    v.wrong = e.session.wrong;
  }

  /** The page opened: hear notes from now on. */
  attach() {
    this.open = true;
    void this.engine;
  }

  /** The page closed: stop the clock and stop listening. */
  detach() {
    this.suspend();
    this.open = false;
  }

  /** Starting or resuming a drill closes the tuner, which would keep its notes. */
  start() {
    void setTunerMode(false);
    const e = this.engine;
    e.setSource(audio.info?.kind ?? 'browser');
    e.start(performance.now());
    this.view.started = true;
    this.view.feedback = null;
    this.refresh();
  }

  togglePause() {
    if (!this.view.started) return this.start();
    if (this.engine.paused) void setTunerMode(false);
    this.engine.toggle(performance.now());
    this.refresh();
  }

  /** Stop the clock (leaving the page, losing audio, opening the tuner, end of a round). */
  suspend() {
    const e = this.engineRef;
    if (e && this.view.started && !e.paused) {
      e.pause(performance.now());
      this.refresh();
    }
  }

  resetSession() {
    this.engine.resetSession();
    this.view.feedback = null;
    this.refresh();
  }

  private onEvent(ev: DetectorEvent) {
    const e = this.engineRef;
    if (!e || !this.open || !this.view.started) return;
    if (this.hooks.accepts && !this.hooks.accepts(ev)) return;
    if (ev.kind === 'onset' || ev.kind === 'unpitched') {
      e.onPick(ev.receivedMs);
      return;
    }
    if (ev.kind !== 'note' && ev.kind !== 'chord' && ev.kind !== 'wrong-chord') return;
    const target = e.current;
    const paused = e.paused;
    const asked = e.queue[0];
    const out =
      ev.kind === 'note'
        ? e.onNote(ev.midi, ev.pluckMs, ev.receivedMs)
        : e.onStrum(ev.kind === 'chord' ? null : ev.midi, ev.pluckMs, ev.receivedMs, ev.notes);
    capLog('outcome', {
      mode: e.mode,
      outcome: out.kind,
      target,
      pausedBefore: paused,
      played: Math.round(ev.midi),
      midi: ev.midi,
      clarity: ev.clarity,
      levelDb: ev.levelDb,
      onsetFrame: ev.onsetFrame,
      pluckMs: ev.pluckMs,
      responseMs: out.kind === 'correct' || out.kind === 'strum' ? out.attempt.responseMs : undefined,
    });
    if (out.kind === 'correct' || out.kind === 'part') {
      this.view.feedback = { text: out.kind === 'part' ? out.note.spelled : out.spelled, octave: midiName(ev.midi), correct: true, seq: ++this.seq };
    } else if (out.kind === 'strum') {
      this.view.feedback = { text: itemName(asked), octave: '', correct: true, seq: ++this.seq };
    } else if (out.kind === 'lead' && out.ok) {
      this.view.feedback = { text: out.target.root, octave: midiName(ev.midi), correct: true, seq: ++this.seq };
    } else if (out.kind === 'wrong' || out.kind === 'lead') {
      this.view.feedback = {
        text: pcName(out.midi),
        octave: midiName(out.midi),
        correct: false,
        note: this.wrongNote(out.midi, out.target, out.kind === 'lead'),
        seq: ++this.seq,
      };
    }
    this.refresh();
    if (out.kind === 'correct' || out.kind === 'part' || out.kind === 'strum' || out.kind === 'wrong') this.hooks.onOutcome?.(out, ev);
  }

  private tick() {
    const e = this.engineRef;
    if (!e || !this.open || !this.view.started) return;
    const { paused, shown } = e;
    e.autoPauseMs = autoPauseMs(synced.settings);
    e.tick(performance.now());
    if (e.paused !== paused || e.shown !== shown) this.refresh();
  }
}
