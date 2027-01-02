// Settings: some stay on this computer (input device, detection knobs per device),
// some follow the account (drill choices, A4). Synced settings: last write wins.

import { api } from './api';
import { isGuest } from './account.svelte';
import { DEFAULT_HELPER_PORT } from './audio/helper';
import type { DetectorParams, ParamKey } from './audio/params';
import { fitBox, shapeBox, toSpelling } from '../../../shared/fretboard';
import { INSTRUMENTS, activeInstrument, playedInstruments, type InstrumentId } from '../../../shared/instruments';
import {
  DEFAULT_CHORDS,
  currentChords,
  DEFAULT_INTERVALS,
  DEFAULT_SYNCED,
  boxShape,
  defaultFretboard,
  fretCount,
  instrumentPatch,
  instrumentSettings,
  type ChordsConfig,
  type FretboardConfig,
  type HeatmapChoice,
  type InstrumentSettings,
  type IntervalsConfig,
  type SyncedSettings,
  type ThemeChoice,
  type ThemeColors,
} from '../../../shared/types';
import { activeTheme, applyTheme, parseShared } from './themes';

export type InputSelection =
  | { kind: 'browser'; deviceId: string; label: string; channel: number }
  | { kind: 'helper'; device: string; channel: number; bufferSize: number | null };

export function load<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return v == null ? fallback : (JSON.parse(v) as T);
  } catch {
    return fallback;
  }
}
export function save(key: string, value: unknown) {
  localStorage.setItem(key, JSON.stringify(value));
}

/** Each instrument's input. Before bass there was one ('nt.input'): it is guitar's. */
function loadInputs(): Record<InstrumentId, InputSelection | null> {
  const saved = load<Partial<Record<InstrumentId, InputSelection | null>> | null>('nt.inputs', null);
  return saved
    ? { guitar: saved.guitar ?? null, bass: saved.bass ?? null }
    : { guitar: load<InputSelection | null>('nt.input', null), bass: null };
}

/** The drills' pages, in the header's order. */
export const DRILLS = ['fretboard', 'intervals', 'chords', 'chart'] as const;
export type Page = (typeof DRILLS)[number];
/** Chord shapes are a guitar's. */
const GUITAR_ONLY: readonly Page[] = ['chords'];
export const playable = (d: Page): boolean => instrument() === 'guitar' || !GUITAR_ONLY.includes(d);

/** The drills with a view on the Stats page. */
export const STATS_DRILLS = ['fretboard', 'intervals', 'chords'] as const;
export type Drill = (typeof STATS_DRILLS)[number];

function loadStatsDrill(): Drill {
  const saved = load<Drill>('nt.statsDrill', 'fretboard');
  return STATS_DRILLS.includes(saved) ? saved : 'fretboard';
}

export const local = $state({
  inputs: loadInputs(),
  helperPort: load<number>('nt.helperPort', DEFAULT_HELPER_PORT),
  /** Detection overrides per input device and instrument (only values changed from the defaults); keys from inputKey. */
  params: load<Record<string, Partial<DetectorParams>>>('nt.params', {}),
  /** Which sliders the custom theme's color picker shows. */
  colorModel: load<ColorModel>('nt.colorModel', 'hsl'),
  /** The drill the Stats page shows: the one last opened, or picked there since. */
  statsDrill: loadStatsDrill(),
});

export type ColorModel = 'hsl' | 'rgb';

export function setColorModel(m: ColorModel) {
  local.colorModel = m;
  save('nt.colorModel', m);
}

export function setStatsDrill(d: Drill) {
  local.statsDrill = d;
  save('nt.statsDrill', d);
}

/**
 * Detection settings are kept per device and instrument: a Focusrite and a laptop
 * mic need different gates, and a bass needs a lower range than a guitar on the
 * same input. Guitar keys are as they were before bass.
 */
export function inputKey(sel: InputSelection | null, inst: InstrumentId = instrument()): string {
  const dev = !sel ? 'none' : sel.kind === 'browser' ? `browser:${sel.label}` : `helper:${sel.device}`;
  return inst === 'guitar' ? dev : `${inst}|${dev}`;
}

/** The current instrument's input. */
export function currentInput(): InputSelection | null {
  return local.inputs[instrument()];
}

/** Set the current instrument's input. */
export function setInput(sel: InputSelection | null) {
  local.inputs = { ...local.inputs, [instrument()]: sel };
  save('nt.inputs', local.inputs);
}

export function setHelperPort(port: number) {
  local.helperPort = port;
  save('nt.helperPort', port);
}

export function setParam(sel: InputSelection | null, key: ParamKey, value: number) {
  const k = inputKey(sel);
  local.params[k] = { ...(local.params[k] ?? {}), [key]: value };
  save('nt.params', local.params);
}

/** Set several at once; a value that is the default (`defaults`) is no longer an override. */
export function setParams(sel: InputSelection | null, values: Partial<DetectorParams>, defaults: DetectorParams) {
  const k = inputKey(sel);
  const all = { ...(local.params[k] ?? {}), ...values };
  local.params[k] = Object.fromEntries(Object.entries(all).filter(([key, v]) => v !== defaults[key as ParamKey]));
  save('nt.params', local.params);
}

export function resetParams(sel: InputSelection | null) {
  delete local.params[inputKey(sel)];
  save('nt.params', local.params);
}

/**
 * Keep the practice box on the frets shown (saved boxes may predate the fret
 * count), read an old 'both' spelling as 'all', and with custom boxes off turn
 * a custom box into 12x1 (kept as the custom box for when they're back on).
 */
function tidyFretboard(f: FretboardConfig, inst: InstrumentId, customBoxes: boolean): FretboardConfig {
  const frets = fretCount(f, inst);
  const box = fitBox(f.box, frets);
  const spelling = toSpelling(f.spelling);
  if (!customBoxes && boxShape(f) === 'custom') {
    const preset = shapeBox(box, '12x1', INSTRUMENTS[inst].tuning, frets) ?? defaultFretboard(inst).box;
    return { ...f, spelling, shape: '12x1', box: preset, customBox: box };
  }
  return box === f.box && spelling === f.spelling ? f : { ...f, box, spelling };
}

/** Settings saved while there was a Chord Tones drill hold its choices: left out. */
function withoutDrill<T extends object>(saved: T): T {
  const { drill: _, ...rest } = saved as T & { drill?: unknown };
  return rest as T;
}

function withDefaults(saved: Partial<SyncedSettings>): SyncedSettings {
  const s = { ...DEFAULT_SYNCED, ...withoutDrill(saved) };
  const custom = s.customBoxes ?? false;
  const fretboard = tidyFretboard(s.fretboard, 'guitar', custom);
  const bass = s.bass && { ...withoutDrill(s.bass), fretboard: tidyFretboard(s.bass.fretboard, 'bass', custom) };
  return { ...s, fretboard, ...(s.chords && { chords: currentChords(s.chords) }), ...(bass && { bass }) };
}

/** Offer the Custom box shape, or not (a custom box in use becomes 12x1). */
export function setCustomBoxes(on: boolean) {
  updateSynced(withDefaults({ ...synced.settings, customBoxes: on }));
}

export const synced = $state({
  settings: withDefaults(load<Partial<SyncedSettings>>('nt.synced', {})),
  updatedAt: load<number>('nt.syncedAt', 0),
});

/** The instruments the user plays (at least one). */
export function played(): InstrumentId[] {
  return playedInstruments(synced.settings.instruments);
}

/** The instrument in use: its input, detection settings, drill choices and stats. */
export function instrument(): InstrumentId {
  return activeInstrument(synced.settings.instrument, played());
}

/** Both instruments are played, so pages show the Guitar | Bass switch and instrument names. */
export function bothInstruments(): boolean {
  return played().length > 1;
}

export function setInstrument(inst: InstrumentId) {
  if (inst !== instrument()) updateSynced({ instrument: inst });
}

export function setPlayed(list: InstrumentId[]) {
  if (list.length) updateSynced({ instruments: list });
}

/** The current instrument's drill choices. */
export function drillSettings(inst: InstrumentId = instrument()): InstrumentSettings {
  return instrumentSettings(synced.settings, inst);
}

/** The current instrument's interval choices. */
export function intervalSettings(): IntervalsConfig {
  return drillSettings().intervals ?? DEFAULT_INTERVALS;
}

/** The chords drill's choices: guitar only. */
export const chordSettings = (): ChordsConfig => synced.settings.chords ?? DEFAULT_CHORDS;

/** Change an instrument's drill choices. */
export function updateInstrument(patch: Partial<InstrumentSettings>, inst: InstrumentId = instrument()) {
  updateSynced(instrumentPatch(synced.settings, inst, patch));
}

export function setTheme(theme: ThemeChoice) {
  updateSynced({ theme });
}

/** Use these colors as the custom theme (and switch to it). */
export function setCustomTheme(customTheme: ThemeColors) {
  updateSynced({ theme: 'custom', customTheme });
}

export function setHeatmap(heatmap: HeatmapChoice) {
  updateSynced({ heatmap });
}

/** Use these colors (worst to best) as the custom heatmap (and switch to it). */
export function setCustomHeat(customHeat: string[]) {
  updateSynced({ heatmap: 'custom', customHeat });
}

let pushTimer: ReturnType<typeof setTimeout> | null = null;

export function updateSynced(patch: Partial<SyncedSettings>) {
  synced.settings = { ...synced.settings, ...patch };
  synced.updatedAt = Date.now();
  save('nt.synced', synced.settings);
  save('nt.syncedAt', synced.updatedAt);
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = setTimeout(pushSynced, 800);
}

// A shared theme link (?theme=...) becomes this user's custom theme. The
// address loses the parameter so a reload doesn't apply it again.
{
  const url = new URL(location.href);
  const shared = parseShared(url.searchParams.get('theme'));
  if (url.searchParams.has('theme')) {
    url.searchParams.delete('theme');
    history.replaceState(history.state, '', url);
  }
  if (shared) setCustomTheme(shared);
}

// Color the page before the first paint (App.svelte follows later changes).
applyTheme(activeTheme(synced.settings));

async function pushSynced() {
  if (isGuest()) return; // guests keep these on this computer only
  try {
    await api('PUT', '/api/settings', { settings: synced.settings, updatedAt: synced.updatedAt });
  } catch {
    // Offline or signed out: the next load or change will push again.
  }
}

/**
 * Reconcile with the server after signing in: the newer copy wins. With
 * `preferServer` (signing in from guest mode) the account's saved copy wins, and
 * the guest's choices only fill in a brand-new account.
 */
export async function loadSynced(preferServer = false) {
  const res = await api<{ settings: SyncedSettings | null; updatedAt: number }>('GET', '/api/settings');
  if (res.settings && (preferServer || res.updatedAt >= synced.updatedAt)) {
    // An account saved before themes (or heatmaps) existed keeps the ones in use here.
    synced.settings = withDefaults({
      ...res.settings,
      theme: res.settings.theme ?? synced.settings.theme,
      customTheme: res.settings.customTheme ?? synced.settings.customTheme,
      heatmap: res.settings.heatmap ?? synced.settings.heatmap,
      customHeat: res.settings.customHeat ?? synced.settings.customHeat,
    });
    synced.updatedAt = res.updatedAt;
    save('nt.synced', synced.settings);
    save('nt.syncedAt', synced.updatedAt);
  } else if (synced.updatedAt > res.updatedAt || (preferServer && !res.settings)) {
    if (!synced.updatedAt) synced.updatedAt = Date.now();
    await pushSynced();
  }
}

/**
 * Forget account-specific data on this computer when signing out. The theme
 * and heatmap stay: the page shouldn't change color under the user as they
 * sign out.
 */
export function clearSyncedCache() {
  const { theme, customTheme, heatmap, customHeat } = synced.settings;
  const kept = Object.fromEntries(Object.entries({ theme, customTheme, heatmap, customHeat }).filter(([, v]) => v !== undefined));
  synced.settings = { ...DEFAULT_SYNCED, ...kept };
  synced.updatedAt = 0;
  localStorage.removeItem('nt.syncedAt');
  if (Object.keys(kept).length) save('nt.synced', kept);
  else localStorage.removeItem('nt.synced');
}

/** After an account reset: forget its settings here too, theme included. */
export function forgetSyncedSettings() {
  localStorage.removeItem('nt.synced');
  localStorage.removeItem('nt.syncedAt');
}
