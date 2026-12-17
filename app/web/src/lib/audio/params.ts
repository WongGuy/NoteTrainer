import { ai } from '../../../../shared/ai';
// Detection settings: keys mirror nt-dsp's Params::KEYS (the WASM wire order).
// Defaults are read from the WASM module itself, so Rust stays the source of truth.

export const PARAM_KEYS = [
  'a4Hz',
  'minFreqHz',
  'maxFreqHz',
  'gateDb',
  'onsetDb',
  'onsetBands',
  'onsetFastMs',
  'onsetSlowMs',
  'minGapMs',
  'attackSkipMs',
  'yinThreshold',
  'confirmations',
  'hopMs',
  'maxWaitMs',
  'subharmonicCheck',
  'tunerMode',
  'pitchChangeNotes',
  'pitchChangeDb',
  'inputGainDb',
  'repeatMs',
] as const;
export type ParamKey = (typeof PARAM_KEYS)[number];
export type DetectorParams = Record<ParamKey, number>;

export interface ParamMeta {
  key: ParamKey;
  label: string;
  help: string;
  group: 'Input' | 'Picks' | 'Pitch' | 'Range' | 'Safety net';
  min: number;
  max: number;
  step: number;
  toggle?: boolean;
  unit?: string;
}

/** Knobs shown in Settings (a4Hz is a synced setting; tunerMode is set by the Tuner page). */
export const PARAM_META: ParamMeta[] = [
  { key: 'inputGainDb', group: 'Input', label: ai('Input gain'), unit: 'dB', min: -24, max: 36, step: 0.5,
    help: ai('Boosts or cuts the signal before detection (the level meter and the noise gate are after it). If the input clips, turn down the gain on your audio interface instead: clipping happens before this.') },
  { key: 'gateDb', group: 'Input', label: ai('Noise gate'), unit: 'dBFS', min: -100, max: 0, step: 1,
    help: ai('Sounds quieter than this are ignored. Set it above the hiss and handling noise between notes (the grey part of the level trace), below your softest notes.') },
  { key: 'onsetDb', group: 'Picks', label: ai('Pick sensitivity'), unit: 'dB', min: 0.5, max: 20, step: 0.5,
    help: ai('How sharply the level must jump to count as a pick (the yellow line in the pick trace). Lower catches softer picks but risks double counts.') },
  { key: 'repeatMs', group: 'Picks', label: ai('Same-note repeat window'), unit: 'ms', min: 0, max: 500, step: 5,
    help: ai('A pick that gives the same note as the previous pick this soon is treated as part of it (the pick scraping the string before the real attack). 0 turns this off.') },
  { key: 'onsetBands', group: 'Picks', label: ai('Per-band pick detection'), min: 0, max: 1, step: 1, toggle: true,
    help: ai('Also look for jumps in six octave bands, so a new note replacing an equally loud one is still caught.') },
  { key: 'minGapMs', group: 'Picks', label: ai('Minimum time between picks'), unit: 'ms', min: 5, max: 500, step: 1,
    help: ai('A second pick sooner than this is ignored, unless it is much louder (the real attack after pick scrape).') },
  { key: 'onsetFastMs', group: 'Picks', label: ai('Fast level follower'), unit: 'ms', min: 0.2, max: 20, step: 0.1,
    help: ai('Reaction time of the pick detector. Shorter is quicker but twitchier on low strings.') },
  { key: 'onsetSlowMs', group: 'Picks', label: ai('Slow level follower'), unit: 'ms', min: 5, max: 500, step: 1,
    help: ai('What a pick is compared against. Longer is steadier.') },
  { key: 'attackSkipMs', group: 'Pitch', label: ai('Skip pick noise'), unit: 'ms', min: 0, max: 30, step: 0.5,
    help: ai('Ignore this much of the attack before measuring pitch.') },
  { key: 'yinThreshold', group: 'Pitch', label: ai('Pitch strictness'), min: 0.01, max: 0.6, step: 0.01,
    help: ai('How cleanly the sound must repeat to count as a pitch (0 = perfectly). Lower is stricter: the default ignores squeaks from sliding your hand along the neck, but may miss notes picked while other strings ring. If you let strings ring (arpeggios, open strings under a melody), try 0.15.') },
  { key: 'confirmations', group: 'Pitch', label: ai('Readings that must agree'), min: 1, max: 8, step: 1,
    help: ai('Consecutive pitch readings that must agree. 1 is fastest; more is safer.') },
  { key: 'hopMs', group: 'Pitch', label: ai('Time between readings'), unit: 'ms', min: 0.5, max: 20, step: 0.5,
    help: ai('Shorter reacts faster and uses more CPU.') },
  { key: 'maxWaitMs', group: 'Pitch', label: ai('Give up after'), unit: 'ms', min: 20, max: 1000, step: 5,
    help: ai('A pick with no clear pitch by then is dropped.') },
  { key: 'subharmonicCheck', group: 'Pitch', label: ai('Octave check'), min: 0, max: 1, step: 1, toggle: true,
    help: ai('Waits to see the octave below before answering, to get the octave right with weak low notes (phone mics). A bit slower; note names are right either way.') },
  { key: 'minFreqHz', group: 'Range', label: ai('Lowest pitch'), unit: 'Hz', min: 25, max: 400, step: 1,
    help: ai('Lower notes need longer to measure. 70 Hz covers standard tuning and drop D.') },
  { key: 'maxFreqHz', group: 'Range', label: ai('Highest pitch'), unit: 'Hz', min: 400, max: 4000, step: 10,
    help: ai('Highest pitch to report.') },
  { key: 'pitchChangeNotes', group: 'Safety net', label: ai('Notes from pitch changes'), min: 0, max: 1, step: 1, toggle: true,
    help: ai('Report a new note when the pitch moves without a detected pick (very fast playing; also slides and hammer-ons).') },
  { key: 'pitchChangeDb', group: 'Safety net', label: ai('Pitch change loudness window'), unit: 'dB', min: 0, max: 40, step: 1,
    help: ai('A pitch change only counts if it is at most this much quieter than the last note, so strings left ringing are ignored.') },
];

export function toArray(p: DetectorParams): number[] {
  return PARAM_KEYS.map((k) => p[k]);
}

export interface Dsp {
  bytes: ArrayBuffer;
  defaults: DetectorParams;
}

let dspPromise: Promise<Dsp> | null = null;

/** Fetch the detector WASM once; read its default settings. */
export function loadDsp(): Promise<Dsp> {
  dspPromise ??= (async () => {
    const res = await fetch('/nt_dsp.wasm');
    if (!res.ok) throw new Error(ai('Could not load the note detector (nt_dsp.wasm)'));
    const bytes = await res.arrayBuffer();
    const { instance } = await WebAssembly.instantiate(bytes, {});
    const ex = instance.exports as unknown as {
      memory: WebAssembly.Memory;
      nt_default_params(): void;
      nt_param_count(): number;
      nt_params_ptr(): number;
    };
    ex.nt_default_params();
    const n = ex.nt_param_count();
    if (n !== PARAM_KEYS.length) throw new Error(ai(`Detector has ${n} settings; the page expects ${PARAM_KEYS.length}`));
    const arr = new Float32Array(ex.memory.buffer, ex.nt_params_ptr(), n);
    const defaults = Object.fromEntries(PARAM_KEYS.map((k, i) => [k, Math.round(arr[i] * 1e4) / 1e4])) as DetectorParams;
    return { bytes, defaults };
  })();
  return dspPromise;
}
