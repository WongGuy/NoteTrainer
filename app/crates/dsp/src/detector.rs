//! Onset-gated YIN pitch detector.
//!
//! Signal path, per input frame:
//!
//! ```text
//! input ─┬─ (anti-alias + decimate when the device runs above 64 kHz)
//!        └─ high-pass (DC/rumble) ─ low-pass (5 kHz) ─┬─ ring buffer ── YIN (after a pick)
//!                                                     ├─ broadband level followers ───────┐
//!                                                     └─ octave bands ─── level followers ─┴─ pick (onset) detector
//! ```
//!
//! Level followers: the fast one rises within `onset_fast_ms` but falls over about
//! 1.5 periods of the lowest note (per band: of the band's lowest frequency), so it
//! does not ripple with the waveform (a 2 ms follower on a low E swings several dB
//! every cycle, which used to re-fire picks).
//! The slow one smooths the fast one over `onset_slow_ms`.
//!
//! A pick fires when the fast level follower jumps `onset_db` above the slow one,
//! either for the whole signal or in any one octave band (so a new note is caught
//! even when it replaces an equally loud one in another register), and the signal
//! is above the noise gate. After `attack_skip_ms`, YIN runs every `hop_ms` on everything
//! captured since the pick. A note is reported once `confirmations` estimates in a
//! row round to the same semitone. With `subharmonic_check` on, a candidate is only
//! accepted once the window can also see one octave below it, and a clearly deeper
//! dip at 2x the period wins, which prevents octave-up errors.
//!
//! Double-pick guards: within `min_gap_ms` of a pick, a new one only counts if it is
//! `onset_db` louder than anything since the last (the real attack after the pick
//! scraping the string). A pick whose note equals the previous pick's within
//! `repeat_ms` is reported as `Repeat`, not `Note`. So is one, at any time, that gives
//! the note already sounding without the level rising (`SAME_NOTE_RISE_DB`): string or
//! hand noise in one quiet octave band, or a click from samples lost on the way in, over
//! a note that just keeps ringing.
//!
//! Safety net: while a note sounds with no pick in progress, the pitch is re-checked
//! every few milliseconds. If it settles on a different semitone at a similar
//! loudness, that is reported as a new note (its onset is estimated).
//!
//! With `ringing` on, none of that runs but the level followers: `ringing.rs` finds and
//! reads the picks.

use crate::params::Params;
use crate::ringing::{Chords, Heard, Ringing};
use crate::{hz_to_midi, midi_to_hz, MIN_FREQ_FLOOR_HZ};

/// Most events a single `process` call can report. Extra events are dropped.
pub const MAX_EVENTS: usize = 16;

/// Centre frequencies of the onset detector's octave bands. The lowest (bass) band
/// runs only when the pitch range reaches below [`LOW_BAND_BELOW_HZ`].
const BAND_HZ: [f32; 7] = [55.0, 110.0, 220.0, 440.0, 880.0, 1760.0, 3520.0];
const NB: usize = BAND_HZ.len();
/// The 55 Hz band covers roughly 40-75 Hz: only worth running for a range that goes there.
const LOW_BAND_BELOW_HZ: f32 = 80.0;

/// How far the level must rise from its lowest point since the last note for a pick of
/// that same note to count as a new one, dB. On recorded notes, noise that sets off a
/// band raises it by about 1 dB (at most 1.5 as a rule), picking again by 3 to 24 dB.
const SAME_NOTE_RISE_DB: f32 = 2.0;
/// How long after a pick to keep waiting for that rise, ms: the pick scraping the ringing
/// string can set off the detector this long before the real attack.
const SAME_NOTE_HOLD_MS: f32 = 60.0;
/// Exact zeros in a row, in samples, that mean lost audio: a live input always has some
/// noise. The level drop they cause is not the string going quiet.
const GAP_MIN_SAMPLES: usize = 8;
/// Zeros for longer than this are real silence (a muted or gated input), ms.
const GAP_MAX_MS: f32 = 50.0;
/// How long the level takes to recover after a gap, ms.
const GAP_RECOVER_MS: f32 = 15.0;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
#[repr(u32)]
pub enum EventKind {
    /// A picked note with a confident pitch.
    #[default]
    Note = 1,
    /// A pick whose pitch could not be determined in time.
    Unpitched = 2,
    /// Continuous pitch reading (tuner mode only). `freq_hz` is 0 when silent/unclear.
    Pitch = 3,
    /// A pick was detected. A `Note`, `Repeat` or `Unpitched` for the same pick follows.
    Onset = 4,
    /// A pick that gave the same note as the previous pick within `repeat_ms`, or the
    /// note already sounding without getting louder: not a new note.
    Repeat = 5,
    /// `ringing` only: the chord asked for, strummed. With several ways to play it (`set_chords`),
    /// `freq_hz` is the list's id and `midi` the place in it of the one played.
    Chord = 6,
    /// `ringing` only: that chord strummed with one note wrong, which is `midi`.
    WrongChord = 7,
}

/// Number of points kept in the scope history ring.
pub const SCOPE_LEN: usize = 512;
/// Scope resolution, ms per point.
pub const SCOPE_MS: f32 = 5.0;

/// One point of the detector's scope trace: what the pick detector saw over `SCOPE_MS`.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
#[repr(C)]
pub struct ScopePoint {
    /// Highest short-term level, dBFS (after input gain).
    pub level_db: f32,
    /// Strongest pick signal: how far the fast level rose above the slow one, dB
    /// (largest of the whole signal and the loud-enough octave bands).
    pub onset_db: f32,
    /// Bit 0: the raw input clipped (|x| >= 0.999 before gain).
    pub flags: u32,
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Event {
    pub kind: EventKind,
    /// Input frame (device sample rate, counted from stream start) of the pick.
    pub onset_frame: u64,
    /// Input frame at which this event was decided.
    pub emit_frame: u64,
    pub freq_hz: f32,
    /// Fractional MIDI note number (69 = A4 at `a4_hz`).
    pub midi: f32,
    /// YIN clarity, 0..1 (1 = perfectly periodic).
    pub clarity: f32,
    /// Short-term level, dBFS (a full-scale sine reads 0).
    pub level_db: f32,
}

#[derive(Clone, Copy, Default)]
struct Biquad {
    b0: f32,
    b1: f32,
    b2: f32,
    a1: f32,
    a2: f32,
    z1: f32,
    z2: f32,
}

impl Biquad {
    fn set_bandpass(&mut self, fs: f32, fc: f32, q: f32) {
        let w0 = 2.0 * core::f32::consts::PI * (fc / fs).clamp(1e-5, 0.49);
        let (s, c) = w0.sin_cos();
        let alpha = s / (2.0 * q);
        let a0 = 1.0 + alpha;
        self.b0 = alpha / a0;
        self.b1 = 0.0;
        self.b2 = -alpha / a0;
        self.a1 = -2.0 * c / a0;
        self.a2 = (1.0 - alpha) / a0;
    }

    fn set(&mut self, fs: f32, fc: f32, q: f32, highpass: bool) {
        let w0 = 2.0 * core::f32::consts::PI * (fc / fs).clamp(1e-5, 0.49);
        let (s, c) = w0.sin_cos();
        let alpha = s / (2.0 * q);
        let a0 = 1.0 + alpha;
        let (b0, b1, b2) = if highpass {
            ((1.0 + c) / 2.0, -(1.0 + c), (1.0 + c) / 2.0)
        } else {
            ((1.0 - c) / 2.0, 1.0 - c, (1.0 - c) / 2.0)
        };
        self.b0 = b0 / a0;
        self.b1 = b1 / a0;
        self.b2 = b2 / a0;
        self.a1 = -2.0 * c / a0;
        self.a2 = (1.0 - alpha) / a0;
    }

    #[inline(always)]
    fn run(&mut self, x: f32) -> f32 {
        let y = self.b0 * x + self.z1;
        self.z1 = self.b1 * x - self.a1 * y + self.z2;
        self.z2 = self.b2 * x - self.a2 * y;
        y
    }

    fn flush(&mut self) {
        if self.z1.abs() < 1e-20 {
            self.z1 = 0.0;
        }
        if self.z2.abs() < 1e-20 {
            self.z2 = 0.0;
        }
    }

    fn clear(&mut self) {
        self.z1 = 0.0;
        self.z2 = 0.0;
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum State {
    Idle,
    Analyzing,
}

/// Derived, sample-count versions of the settings.
#[derive(Clone, Copy, Default)]
struct Derived {
    tau_min: usize,
    tau_max: usize,
    n_cap: usize,
    min_n: usize,
    hop: usize,
    skip: usize,
    min_gap: usize,
    max_wait: usize,
    tuner_hop: usize,
    gate_pow: f32,
    onset_ratio: f32,
    rearm_ratio: f32,
    k_fast: f32,
    k_rel: f32,
    k_rel_band: [f32; NB],
    k_slow: f32,
    gain: f32,
    repeat: u64,
    same_rise: f32,
    same_hold: usize,
    gap_max: usize,
    gap_recover: usize,
    scope_hop: usize,
    bands_on: bool,
    /// First band that can fire a pick (leaves out the bass band when the range doesn't need it).
    band_lo: usize,
    confirmations: u32,
    subharmonic: bool,
    tuner: bool,
    ringing: bool,
    change_on: bool,
    change_hop: usize,
    change_ratio: f32,
}

pub struct Detector {
    sample_rate: f32,
    decim: usize,
    ar: f32,
    params: Params,
    dv: Derived,

    aa: [Biquad; 2],
    hp: Biquad,
    lp: Biquad,
    bands: [Biquad; NB],

    fast_b: f32,
    slow_b: f32,
    band_fast: [f32; NB],
    band_slow: [f32; NB],
    armed_b: bool,
    armed_m: bool,
    /// Highest slow level since the last pick (for the min-gap override).
    peak_since_onset: f32,
    /// Note and onset frame of the last pick that produced a note (for `repeat_ms`).
    last_pick_note: i32,
    last_pick_frame: u64,
    /// Highest level since the last note, and the lowest since that peak.
    note_peak: f32,
    note_low: f32,
    /// How far the level has risen above `note_low` since the last pick (power ratio).
    pick_rise: f32,
    /// The pick in progress reads as the note already sounding, no louder (yet).
    held: bool,
    /// Exact zeros in a row at the input, and samples left until the level has recovered.
    zeros: usize,
    recovering: usize,

    ring: Vec<f32>,
    ring_mask: usize,
    written: u64,

    frame_pos: u64,
    decim_phase: usize,
    state: State,
    since_onset: usize,
    since_attempt: usize,
    onset_frame: u64,
    cand_note: i32,
    cand_count: u32,
    tuner_since: usize,
    last_note: i32,
    last_note_pow: f32,
    since_change_check: usize,
    chg_note: i32,
    chg_count: u32,
    chg_first_frame: u64,

    strings: Ringing,

    win: Vec<f32>,
    d: Vec<f32>,
    cm: Vec<f32>,

    events: [Event; MAX_EVENTS],
    n_events: usize,
    peak: f32,

    scope: [ScopePoint; SCOPE_LEN],
    scope_count: u64,
    scope_since: usize,
    scope_level: f32,
    scope_onset: f32,
    scope_flags: u32,
}

impl Detector {
    /// Create a detector for a stream at `sample_rate`. Allocates all buffers here,
    /// so call this off the audio thread.
    pub fn new(sample_rate: f32, params: Params) -> Self {
        let sample_rate = if sample_rate.is_finite() && sample_rate >= 8000.0 {
            sample_rate
        } else {
            48000.0
        };
        let decim = if sample_rate <= 64_000.0 {
            1
        } else if sample_rate <= 128_000.0 {
            2
        } else {
            4
        };
        let ar = sample_rate / decim as f32;
        let tau_abs = (ar / MIN_FREQ_FLOOR_HZ).ceil() as usize + 2;
        let n_cap_abs = 2 * tau_abs + 160;
        let ring_len = (n_cap_abs + 64).next_power_of_two();

        let mut det = Self {
            sample_rate,
            decim,
            ar,
            params: Params::default(),
            dv: Derived::default(),
            aa: [Biquad::default(); 2],
            hp: Biquad::default(),
            lp: Biquad::default(),
            bands: [Biquad::default(); NB],
            fast_b: 0.0,
            slow_b: 0.0,
            band_fast: [0.0; NB],
            band_slow: [0.0; NB],
            armed_b: true,
            armed_m: true,
            peak_since_onset: 0.0,
            last_pick_note: i32::MIN,
            last_pick_frame: 0,
            note_peak: 0.0,
            note_low: 0.0,
            pick_rise: 1.0,
            held: false,
            zeros: 0,
            recovering: 0,
            ring: vec![0.0; ring_len],
            ring_mask: ring_len - 1,
            written: 0,
            frame_pos: 0,
            decim_phase: 0,
            state: State::Idle,
            since_onset: usize::MAX / 2,
            since_attempt: 0,
            onset_frame: 0,
            cand_note: i32::MIN,
            cand_count: 0,
            tuner_since: 0,
            last_note: i32::MIN,
            last_note_pow: 0.0,
            since_change_check: 0,
            chg_note: i32::MIN,
            chg_count: 0,
            chg_first_frame: 0,
            strings: Ringing::new(ar),
            win: vec![0.0; n_cap_abs],
            d: vec![0.0; tau_abs + 2],
            cm: vec![0.0; tau_abs + 2],
            events: [Event::default(); MAX_EVENTS],
            n_events: 0,
            peak: 0.0,
            scope: [ScopePoint::default(); SCOPE_LEN],
            scope_count: 0,
            scope_since: 0,
            scope_level: 0.0,
            scope_onset: 1.0,
            scope_flags: 0,
        };
        // Anti-alias filter (4th-order Butterworth) at the device rate.
        let aa_fc = 0.45 * ar;
        det.aa[0].set(sample_rate, aa_fc, 0.5412, false);
        det.aa[1].set(sample_rate, aa_fc, 1.3066, false);
        det.set_params(params);
        det
    }

    /// `ringing` only: every way to play the chord asked for, any of which a strum may be.
    /// With none, a strum is compared with the settings' chord. Never allocates.
    pub fn set_chords(&mut self, chords: &Chords) {
        self.strings.set_ways(chords);
    }

    /// Apply new settings. Never allocates, so it may be called from the audio thread.
    pub fn set_params(&mut self, params: Params) {
        let p = params.sanitized();
        if p.ringing != self.params.ringing {
            // The other way of listening starts from nothing.
            self.strings.reset();
            self.state = State::Idle;
            self.held = false;
            self.last_note = i32::MIN;
            self.last_pick_note = i32::MIN;
        }
        self.params = p;
        self.strings.configure(p.a4_hz, p.min_freq_hz, p.max_freq_hz, p.gate_db, p.chord());
        let ar = self.ar;
        let ms = |v: f32| ((v * ar / 1000.0).round() as usize).max(1);
        let tau_abs = self.d.len() - 2;
        let tau_min = ((ar / p.max_freq_hz).floor() as usize).max(2);
        let tau_max = ((ar / p.min_freq_hz).ceil() as usize).clamp(tau_min + 4, tau_abs);
        let n_cap = (2 * tau_max + 128).min(self.win.len());
        self.dv = Derived {
            tau_min,
            tau_max,
            n_cap,
            min_n: (2 * tau_min + 16).max(64).min(n_cap),
            hop: ms(p.hop_ms),
            skip: ((p.attack_skip_ms * ar / 1000.0).round() as usize),
            min_gap: ms(p.min_gap_ms),
            max_wait: ms(p.max_wait_ms),
            tuner_hop: ms(10.0),
            gate_pow: 10f32.powf(p.gate_db / 10.0),
            onset_ratio: 10f32.powf(p.onset_db / 10.0),
            rearm_ratio: 10f32.powf(p.onset_db / 20.0),
            k_fast: 1.0 - (-1.0 / (p.onset_fast_ms * ar / 1000.0)).exp(),
            // Fall over ~1.5 periods of the lowest note: smooth, yet a muted string drops fast.
            k_rel: 1.0 - (-1.0 / (p.onset_fast_ms.max(1500.0 / p.min_freq_hz) * ar / 1000.0)).exp(),
            // Each band falls over ~1.5 periods of its lower edge, so high bands stay quick.
            k_rel_band: BAND_HZ.map(|fc| {
                let fc = fc.min(0.4 * ar);
                1.0 - (-1.0 / (p.onset_fast_ms.max(1500.0 * 1.41 / fc) * ar / 1000.0)).exp()
            }),
            k_slow: 1.0 - (-1.0 / (p.onset_slow_ms * ar / 1000.0)).exp(),
            gain: 10f32.powf(p.input_gain_db / 20.0),
            repeat: (p.repeat_ms * self.sample_rate / 1000.0) as u64,
            same_rise: 10f32.powf(SAME_NOTE_RISE_DB / 10.0),
            // Decide before the pick is given up on.
            same_hold: ms(SAME_NOTE_HOLD_MS.min(p.max_wait_ms - p.hop_ms)),
            gap_max: ms(GAP_MAX_MS),
            gap_recover: ms(GAP_RECOVER_MS),
            scope_hop: ms(SCOPE_MS),
            bands_on: p.onset_bands >= 0.5,
            band_lo: if p.min_freq_hz < LOW_BAND_BELOW_HZ { 0 } else { 1 },
            confirmations: p.confirmations as u32,
            subharmonic: p.subharmonic_check >= 0.5,
            tuner: p.tuner_mode >= 0.5,
            ringing: p.ringing >= 0.5,
            change_on: p.pitch_change_notes >= 0.5,
            change_hop: ms(6.0),
            change_ratio: 10f32.powf(-p.pitch_change_db / 10.0),
        };
        self.hp.set(ar, (p.min_freq_hz * 0.5).max(20.0), 0.7071, true);
        self.lp.set(ar, 5000f32.min(0.45 * ar), 0.7071, false);
        for (b, &fc) in self.bands.iter_mut().zip(BAND_HZ.iter()) {
            b.set_bandpass(ar, fc.min(0.4 * ar), 1.41);
        }
    }

    pub fn params(&self) -> Params {
        self.params
    }

    pub fn sample_rate(&self) -> f32 {
        self.sample_rate
    }

    /// Frames processed since the stream started (device sample rate).
    pub fn frame_pos(&self) -> u64 {
        self.frame_pos
    }

    /// Events produced by the most recent `process` call.
    pub fn events(&self) -> &[Event] {
        &self.events[..self.n_events]
    }

    /// Largest absolute input sample since the last call.
    pub fn take_peak(&mut self) -> f32 {
        core::mem::replace(&mut self.peak, 0.0)
    }

    /// Current short-term level, dBFS (after input gain; a full-scale sine reads 0).
    pub fn level_db(&self) -> f32 {
        10.0 * (self.fast_b + 1e-20).log10()
    }

    /// Total scope points produced so far. Point `i` is at `scope()[i % SCOPE_LEN]`
    /// while `i >= scope_count() - SCOPE_LEN`, and covers device frames
    /// `i * scope_hop_frames() .. (i + 1) * scope_hop_frames()`.
    pub fn scope_count(&self) -> u64 {
        self.scope_count
    }

    pub fn scope(&self) -> &[ScopePoint; SCOPE_LEN] {
        &self.scope
    }

    /// Device frames per scope point.
    pub fn scope_hop_frames(&self) -> usize {
        self.dv.scope_hop * self.decim
    }

    /// Forget all signal history (keeps settings and the frame counter).
    pub fn reset(&mut self) {
        for b in self.aa.iter_mut().chain(self.bands.iter_mut()) {
            b.clear();
        }
        self.hp.clear();
        self.lp.clear();
        self.fast_b = 0.0;
        self.slow_b = 0.0;
        self.band_fast = [0.0; NB];
        self.band_slow = [0.0; NB];
        self.armed_b = true;
        self.armed_m = true;
        self.peak_since_onset = 0.0;
        self.last_pick_note = i32::MIN;
        self.note_peak = 0.0;
        self.note_low = 0.0;
        self.pick_rise = 1.0;
        self.held = false;
        self.zeros = 0;
        self.recovering = 0;
        self.ring.iter_mut().for_each(|v| *v = 0.0);
        self.strings.reset();
        self.state = State::Idle;
        self.since_onset = usize::MAX / 2;
        self.cand_count = 0;
        self.last_note = i32::MIN;
        self.chg_count = 0;
    }

    /// Process one block of mono input.
    pub fn process(&mut self, input: &[f32]) {
        self.process_strided(input, 1, 0);
    }

    /// Process one channel of an interleaved block: samples `offset`,
    /// `offset + stride`, ... Real-time safe.
    pub fn process_strided(&mut self, data: &[f32], stride: usize, offset: usize) {
        self.n_events = 0;
        let stride = stride.max(1);
        let mut i = offset;
        while i < data.len() {
            let x = data[i];
            i += stride;
            let x = if x.is_finite() { x } else { 0.0 };
            if x.abs() >= 0.999 {
                self.scope_flags |= 1;
            }
            let x = x * self.dv.gain;
            let ax = x.abs();
            if ax > self.peak {
                self.peak = ax;
            }
            self.frame_pos += 1;
            if self.decim > 1 {
                let y0 = self.aa[0].run(x);
                let y = self.aa[1].run(y0);
                self.decim_phase += 1;
                if self.decim_phase < self.decim {
                    continue;
                }
                self.decim_phase = 0;
                self.analysis_sample(y);
            } else {
                self.analysis_sample(x);
            }
        }
        self.flush_denormals();
    }

    #[inline(always)]
    fn analysis_sample(&mut self, x: f32) {
        let dv = self.dv;
        let y = self.lp.run(self.hp.run(x));
        self.ring[(self.written as usize) & self.ring_mask] = y;
        self.written += 1;

        // Level followers.
        let eb = y * y;
        self.fast_b += if eb > self.fast_b { dv.k_fast } else { dv.k_rel } * (eb - self.fast_b);
        self.slow_b += dv.k_slow * (self.fast_b - self.slow_b);
        let rb = self.fast_b / (self.slow_b + 1e-12);
        if rb < dv.rearm_ratio {
            self.armed_b = true;
        }
        let mut fire = self.armed_b && rb > dv.onset_ratio;
        let mut strength = rb;

        if dv.bands_on {
            // Largest jump among bands loud enough to matter (10 dB under the gate).
            let band_gate = dv.gate_pow * 0.1;
            let mut max_r = 0.0f32;
            // Every band keeps running so it is warm if the range changes; only bands from
            // `band_lo` up can fire a pick.
            for b in 0..NB {
                let v = self.bands[b].run(y);
                let e = v * v;
                let f = self.band_fast[b];
                let f = f + if e > f { dv.k_fast } else { dv.k_rel_band[b] } * (e - f);
                self.band_fast[b] = f;
                self.band_slow[b] += dv.k_slow * (f - self.band_slow[b]);
                if b >= dv.band_lo && self.band_fast[b] > band_gate {
                    let r = self.band_fast[b] / (self.band_slow[b] + 1e-12);
                    if r > max_r {
                        max_r = r;
                    }
                }
            }
            if max_r < dv.rearm_ratio {
                self.armed_m = true;
            }
            fire |= self.armed_m && max_r > dv.onset_ratio;
            strength = strength.max(max_r);
        }

        // The attack may still be building when its note is reported, so follow it up to
        // its peak first. A pick in progress is measured from the low before it.
        if self.state == State::Idle && self.fast_b > self.note_peak {
            self.note_peak = self.fast_b;
            self.note_low = self.fast_b;
        }
        // Lost audio (a run of zeros) pulls the level down; the string didn't.
        self.zeros = if x == 0.0 { self.zeros.saturating_add(1) } else { 0 };
        if self.zeros >= GAP_MIN_SAMPLES && self.zeros <= dv.gap_max {
            self.recovering = dv.gap_recover;
        } else if self.zeros > dv.gap_max {
            self.recovering = 0;
        }
        if self.recovering > 0 {
            self.recovering -= 1;
        } else {
            self.note_low = self.note_low.min(self.fast_b);
        }
        self.pick_rise = self.pick_rise.max(self.fast_b / (self.note_low + 1e-12));
        // The real attack after a held pick: start over from here, so the pitch is read
        // from the new note and not from the one it replaces.
        let attack = self.held && self.pick_rise >= dv.same_rise;

        self.since_onset = self.since_onset.saturating_add(1);
        // Within the minimum gap only a much louder attack counts (2x `onset_db` above
        // the highest smoothed level since the last pick): the pick scraping the string,
        // then the real attack. The slow level lags an attack, so the attack that fired
        // the last pick cannot fire again this way.
        let gap_ok = self.since_onset >= dv.min_gap
            || self.fast_b > self.peak_since_onset * dv.onset_ratio * dv.onset_ratio;
        if (attack || (fire && gap_ok)) && self.fast_b > dv.gate_pow && !dv.ringing {
            self.armed_b = false;
            self.armed_m = false;
            self.peak_since_onset = 0.0;
            let rise = self.pick_rise;
            self.on_onset();
            if attack {
                self.pick_rise = rise;
            }
        }
        if self.slow_b > self.peak_since_onset {
            self.peak_since_onset = self.slow_b;
        }

        // Scope trace.
        self.scope_level = self.scope_level.max(self.fast_b);
        self.scope_onset = self.scope_onset.max(strength);
        self.scope_since += 1;
        if self.scope_since >= dv.scope_hop {
            self.scope_since = 0;
            self.scope[(self.scope_count as usize) % SCOPE_LEN] = ScopePoint {
                level_db: 10.0 * (self.scope_level + 1e-20).log10(),
                onset_db: 10.0 * self.scope_onset.max(1.0).log10(),
                flags: self.scope_flags,
            };
            self.scope_count += 1;
            self.scope_level = 0.0;
            self.scope_onset = 1.0;
            self.scope_flags = 0;
        }

        if dv.ringing {
            if let Some((ago, heard)) = self.strings.push(x) {
                self.on_heard(ago, heard);
            }
        }

        if self.state == State::Analyzing {
            self.since_attempt += 1;
            if self.since_onset > dv.max_wait || self.fast_b < dv.gate_pow * 0.1 {
                self.emit_unpitched();
            } else if self.since_attempt >= dv.hop && self.since_onset > dv.skip {
                let n = (self.since_onset - dv.skip).min(dv.n_cap);
                if n >= dv.min_n {
                    self.since_attempt = 0;
                    self.attempt(n);
                }
            }
        }

        if self.state == State::Idle && dv.change_on && self.last_note != i32::MIN {
            self.since_change_check += 1;
            if self.since_change_check >= dv.change_hop {
                self.since_change_check = 0;
                self.check_pitch_change();
            }
        }

        if dv.tuner {
            self.tuner_since += 1;
            if self.tuner_since >= dv.tuner_hop {
                self.tuner_since = 0;
                self.tuner_reading();
            }
        }
    }

    /// `ringing.rs` heard something, picked `ago` analysis samples back.
    fn on_heard(&mut self, ago: u64, heard: Heard) {
        let (kind, midi, clarity) = match heard {
            Heard::Note { midi, clarity } => (EventKind::Note, midi, clarity),
            Heard::Again { midi, clarity } => (EventKind::Repeat, midi, clarity),
            Heard::Chord => (EventKind::Chord, 0, 1.0),
            Heard::Way { index } => (EventKind::Chord, index as i32, 1.0),
            Heard::WrongChord { midi } => (EventKind::WrongChord, midi, 1.0),
            Heard::Unsure => (EventKind::Unpitched, 0, 0.0),
        };
        let event = Event {
            kind: EventKind::Onset,
            onset_frame: self.frame_pos.saturating_sub(ago * self.decim as u64),
            emit_frame: self.frame_pos,
            level_db: self.level_db(),
            ..Event::default()
        };
        self.push(event);
        let freq_hz = if kind == EventKind::Chord {
            self.strings.ways_id() as f32
        } else if midi > 0 { midi_to_hz(midi as f32, self.params.a4_hz) } else { 0.0 };
        self.push(Event { kind, freq_hz, midi: midi as f32, clarity, ..event });
    }

    fn on_onset(&mut self) {
        if self.state == State::Analyzing {
            self.emit_unpitched();
        }
        self.state = State::Analyzing;
        self.pick_rise = 1.0;
        self.held = false;
        self.since_onset = 0;
        self.since_attempt = 0;
        self.onset_frame = self.frame_pos;
        self.cand_count = 0;
        self.cand_note = i32::MIN;
        let level_db = self.level_db();
        self.push(Event {
            kind: EventKind::Onset,
            onset_frame: self.onset_frame,
            emit_frame: self.frame_pos,
            level_db,
            ..Event::default()
        });
    }

    fn emit_unpitched(&mut self) {
        self.held = false;
        self.state = State::Idle;
        let level_db = self.level_db();
        self.push(Event {
            kind: EventKind::Unpitched,
            onset_frame: self.onset_frame,
            emit_frame: self.frame_pos,
            level_db,
            ..Event::default()
        });
    }

    fn attempt(&mut self, n: usize) {
        let Some((period, clarity)) = self.estimate(n, true) else {
            self.cand_count = 0;
            return;
        };
        let freq = self.ar / period;
        let p = self.params;
        if freq < p.min_freq_hz * 0.97 || freq > p.max_freq_hz * 1.03 {
            self.cand_count = 0;
            return;
        }
        let midi = hz_to_midi(freq, p.a4_hz);
        let note = midi.round() as i32;
        #[cfg(feature = "trace")]
        eprintln!(
            "  attempt t={:.3}s n={n} midi={midi:.2} clarity={clarity:.3}",
            self.frame_pos as f32 / self.sample_rate
        );
        if note == self.cand_note {
            self.cand_count += 1;
        } else {
            self.cand_note = note;
            self.cand_count = 1;
        }
        if self.cand_count >= self.dv.confirmations {
            let repeat = note == self.last_pick_note
                && self.dv.repeat > 0
                && self.onset_frame.saturating_sub(self.last_pick_frame) < self.dv.repeat;
            // The note already sounding, no louder: noise, or a scrape whose attack is
            // still to come. Keep reading until the hold is over before calling it noise.
            let flat = note == self.last_note && self.pick_rise < self.dv.same_rise;
            if flat && !repeat && self.since_onset < self.dv.same_hold {
                self.held = true;
                return;
            }
            self.held = false;
            self.state = State::Idle;
            if repeat || flat {
                // Part of the previous pick. Keep the window anchored to this pick so a
                // chain of level wobbles stays one note (but not to noise, which would
                // hide a real pick soon after it), and measure the safety net's loudness
                // window from the real attack, not the scrape before it.
                if !flat {
                    self.last_pick_frame = self.onset_frame;
                }
                self.note_peak = self.fast_b;
                self.note_low = self.fast_b;
                self.last_note_pow = self.last_note_pow.max(self.fast_b);
                self.chg_count = 0;
                let level_db = self.level_db();
                self.push(Event {
                    kind: EventKind::Repeat,
                    onset_frame: self.onset_frame,
                    emit_frame: self.frame_pos,
                    freq_hz: freq,
                    midi,
                    clarity,
                    level_db,
                });
            } else {
                self.last_pick_note = note;
                self.last_pick_frame = self.onset_frame;
                self.emit_note(self.onset_frame, freq, midi, clarity);
            }
        }
    }

    fn emit_note(&mut self, onset_frame: u64, freq: f32, midi: f32, clarity: f32) {
        self.last_note = midi.round() as i32;
        self.last_note_pow = self.fast_b;
        self.note_peak = self.fast_b;
        self.note_low = self.fast_b;
        self.chg_count = 0;
        self.since_change_check = 0;
        let level_db = self.level_db();
        self.push(Event {
            kind: EventKind::Note,
            onset_frame,
            emit_frame: self.frame_pos,
            freq_hz: freq,
            midi,
            clarity,
            level_db,
        });
    }

    /// Safety net for picks the level detector missed: report a settled move to a
    /// new semitone, if it is about as loud as the last note.
    fn check_pitch_change(&mut self) {
        let dv = self.dv;
        if self.fast_b < dv.gate_pow || self.fast_b < self.last_note_pow * dv.change_ratio {
            self.chg_count = 0;
            if self.fast_b < dv.gate_pow {
                self.last_note = i32::MIN; // silence: the next sound needs a real pick
            }
            return;
        }
        let n = dv.n_cap.min(self.since_onset);
        if n < dv.min_n {
            return;
        }
        let Some((period, clarity)) = self.estimate(n, false) else {
            self.chg_count = 0;
            return;
        };
        let freq = self.ar / period;
        let p = self.params;
        // Much stricter than for picks: a mix of ringing strings must not pass.
        if freq < p.min_freq_hz * 0.97 || freq > p.max_freq_hz * 1.03 || clarity < 1.0 - 0.4 * p.yin_threshold {
            self.chg_count = 0;
            return;
        }
        let midi = hz_to_midi(freq, p.a4_hz);
        let note = midi.round() as i32;
        // Must sit clearly on a new semitone, not halfway through a bend. A jump by
        // whole octaves without a pick is an estimation flip, not a new note.
        let same_class = self.last_note != i32::MIN && (note - self.last_note).rem_euclid(12) == 0;
        if same_class || (midi - note as f32).abs() > 0.35 {
            self.chg_count = 0;
            return;
        }
        if note == self.chg_note && self.chg_count > 0 {
            self.chg_count += 1;
        } else {
            self.chg_note = note;
            self.chg_count = 1;
            // The window only became clear once mostly filled by the new note.
            self.chg_first_frame = self.frame_pos.saturating_sub((n * self.decim / 2) as u64);
        }
        if self.chg_count > dv.confirmations {
            self.emit_note(self.chg_first_frame, freq, midi, clarity);
        }
    }

    fn tuner_reading(&mut self) {
        let avail = (self.written.min(self.dv.n_cap as u64)) as usize;
        let mut ev = Event {
            kind: EventKind::Pitch,
            onset_frame: self.frame_pos,
            emit_frame: self.frame_pos,
            level_db: self.level_db(),
            ..Event::default()
        };
        if self.fast_b > self.dv.gate_pow && avail >= self.dv.min_n {
            if let Some((period, clarity)) = self.estimate(avail, false) {
                let freq = self.ar / period;
                if freq >= self.params.min_freq_hz * 0.97 && freq <= self.params.max_freq_hz * 1.03 {
                    ev.freq_hz = freq;
                    ev.midi = hz_to_midi(freq, self.params.a4_hz);
                    ev.clarity = clarity;
                }
            }
        }
        self.push(ev);
    }

    /// YIN on the newest `n` analysis samples. Returns (period in samples, clarity).
    fn estimate(&mut self, n: usize, require_coverage: bool) -> Option<(f32, f32)> {
        let dv = self.dv;
        let tau_hi = dv.tau_max.min(n / 2);
        if tau_hi < dv.tau_min + 2 {
            return None;
        }
        // Copy the newest n samples out of the ring.
        let start = self.written - n as u64;
        for (k, w) in self.win[..n].iter_mut().enumerate() {
            *w = self.ring[((start + k as u64) as usize) & self.ring_mask];
        }
        // Difference function and its cumulative-mean normalisation.
        let w = n - tau_hi;
        let x = &self.win[..n];
        self.d[0] = 0.0;
        self.cm[0] = 1.0;
        let mut running = 0.0f32;
        for tau in 1..=tau_hi {
            let dt = diff_sum(&x[..w], &x[tau..tau + w]);
            self.d[tau] = dt;
            running += dt;
            self.cm[tau] = if running > 1e-20 { dt * tau as f32 / running } else { 1.0 };
        }

        // First local minimum whose depth, interpolated between samples, is under
        // the threshold. Interpolating matters: when the true period falls halfway
        // between two samples, the sampled dip can look shallow while the dip at
        // twice the period happens to land on a sample, which used to cause
        // octave-down errors.
        let thr = self.params.yin_threshold;
        let mut t = dv.tau_min.max(1);
        let mut found = None;
        while t < tau_hi {
            let b = self.cm[t];
            if b < self.cm[t - 1] && b <= self.cm[t + 1] {
                let v = interp_min(self.cm[t - 1], b, self.cm[t + 1]);
                if v < thr {
                    found = Some((t, v));
                    break;
                }
            }
            t += 1;
        }
        let (mut t, base_v) = found?;

        if dv.subharmonic {
            if require_coverage && tau_hi < (2 * t + 2).min(dv.tau_max) {
                return None; // can't see an octave below yet; wait for more audio
            }
            // Prefer a clearly deeper dip at twice the period (octave-up errors from a weak
            // fundamental). Off by default: a string still ringing a fifth or an octave
            // away makes the mix genuinely repeat at 2x, which would report the octave below.
            let mut best_v = base_v;
            let mut best_t = t;
            for k in 2..=2usize {
                let c = k * t;
                if c + 2 > tau_hi {
                    break;
                }
                let lo = c.saturating_sub(k + 1).max(dv.tau_min.max(1));
                let hi = (c + k + 1).min(tau_hi - 1);
                let mut mi = lo;
                for j in lo..=hi {
                    if self.cm[j] < self.cm[mi] {
                        mi = j;
                    }
                }
                if mi == lo || mi == hi {
                    continue; // not a real dip inside the search range
                }
                let mv = interp_min(self.cm[mi - 1], self.cm[mi], self.cm[mi + 1]);
                #[cfg(feature = "trace")]
                eprintln!(
                    "  sub k={k} t={t} base={base_v:.4} raw={:.4} at {mi}: {mv:.4} raw={:.4} (n={n} tau_hi={tau_hi})",
                    self.cm[t], self.cm[mi]
                );
                if mv < thr && mv < best_v * 0.5 {
                    best_v = mv;
                    best_t = mi;
                }
            }
            t = best_t;
        }

        // Parabolic interpolation around the minimum.
        let (a, b, c) = (self.cm[t - 1], self.cm[t], self.cm[t + 1]);
        let denom = a - 2.0 * b + c;
        let shift = if denom.abs() > 1e-12 { (0.5 * (a - c) / denom).clamp(-0.5, 0.5) } else { 0.0 };
        Some((t as f32 + shift, (1.0 - b).clamp(0.0, 1.0)))
    }

    #[inline]
    fn push(&mut self, ev: Event) {
        if self.n_events < MAX_EVENTS {
            self.events[self.n_events] = ev;
            self.n_events += 1;
        }
    }

    fn flush_denormals(&mut self) {
        for b in self.aa.iter_mut().chain(self.bands.iter_mut()) {
            b.flush();
        }
        self.hp.flush();
        self.lp.flush();
        for v in [&mut self.fast_b, &mut self.slow_b]
            .into_iter()
            .chain(self.band_fast.iter_mut())
            .chain(self.band_slow.iter_mut())
        {
            if *v < 1e-30 {
                *v = 0.0;
            }
        }
    }
}

/// Value at the vertex of the parabola through three equally spaced points.
#[inline]
fn interp_min(a: f32, b: f32, c: f32) -> f32 {
    let denom = a - 2.0 * b + c;
    if denom <= 1e-12 {
        return b;
    }
    (b - (a - c) * (a - c) / (8.0 * denom)).max(0.0)
}

/// Sum of squared differences, written with independent accumulators so the
/// compiler can vectorise it.
#[inline(always)]
fn diff_sum(a: &[f32], b: &[f32]) -> f32 {
    let mut acc = [0.0f32; 8];
    let ca = a.chunks_exact(8);
    let cb = b.chunks_exact(8);
    let (ra, rb) = (ca.remainder(), cb.remainder());
    for (xa, xb) in ca.zip(cb) {
        for k in 0..8 {
            let d = xa[k] - xb[k];
            acc[k] += d * d;
        }
    }
    let mut s = ((acc[0] + acc[4]) + (acc[1] + acc[5])) + ((acc[2] + acc[6]) + (acc[3] + acc[7]));
    for (xa, xb) in ra.iter().zip(rb) {
        let d = xa - xb;
        s += d * d;
    }
    s
}
