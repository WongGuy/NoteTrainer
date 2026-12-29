// What a recording session saves next to its audio, and what crates/dsp/examples/score_chords.rs reads.

/** How a chord is asked for: its notes one by one, quickly one after another, or strummed. */
export const STYLES = ['one', 'roll', 'strum'] as const;
export type Style = (typeof STYLES)[number];

export interface TakeNote {
  /** 1 = highest. */
  string: number;
  fret: number;
  midi: number;
}

/** A chord played. Positions are samples of audio.wav. */
export interface Take {
  style: Style;
  /** A shape's id (shared/chordShapes.ts), and the chord as shown. */
  shape: string;
  name: string;
  /** In the order they were asked for. */
  notes: TakeNote[];
  /** Shown from here until the next one was. Notes of the one before may ring into it. */
  from: number;
  to: number;
}

export interface Session {
  sampleRate: number;
  input: string;
  /** Nothing played: the input's own noise. */
  silence: [from: number, to: number];
  takes: Take[];
}
