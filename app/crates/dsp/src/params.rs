//! Detection settings. Every field is a user-facing knob in the web UI.
//!
//! The order of [`Params::KEYS`] is the wire order used by the WASM build
//! (a flat `f32` array). The web app reads the keys and defaults from the
//! WASM module, so this file is the single source of truth.

/// Tunable detection settings.
#[derive(Clone, Copy, Debug, PartialEq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
#[cfg_attr(feature = "serde", serde(rename_all = "camelCase", default))]
pub struct Params {
    /// Reference pitch for A4, in Hz.
    pub a4_hz: f32,
    /// Lowest pitch the detector will report. Lower = slower for low notes.
    pub min_freq_hz: f32,
    /// Highest pitch the detector will report.
    pub max_freq_hz: f32,
    /// Noise gate, dBFS. Onsets quieter than this are ignored.
    pub gate_db: f32,
    /// How many dB the short-term level must jump over the long-term level to count as a pick.
    pub onset_db: f32,
    /// 1 = also look for level jumps in octave bands (catches a new note that
    /// replaces an equally loud one). 0 = whole-signal level only.
    pub onset_bands: f32,
    /// Time constant of the fast level follower, ms.
    pub onset_fast_ms: f32,
    /// Time constant of the slow level follower, ms.
    pub onset_slow_ms: f32,
    /// Ignore new picks for this long after one, ms.
    pub min_gap_ms: f32,
    /// Skip this much of the pick transient before measuring pitch, ms.
    pub attack_skip_ms: f32,
    /// YIN threshold (0..1). Lower = stricter, fewer wrong notes, slower.
    pub yin_threshold: f32,
    /// How many consecutive pitch estimates must agree before a note is reported.
    pub confirmations: f32,
    /// Time between pitch estimates, ms.
    pub hop_ms: f32,
    /// Give up on a pick if no pitch is found within this time, ms.
    pub max_wait_ms: f32,
    /// 1 = wait until the octave below is visible and prefer it when its dip is much
    /// deeper (fixes octave-up errors from a weak fundamental, e.g. phone mics; slower
    /// on low strings, and can report the octave below when another string rings a
    /// fifth away). 0 = accept the first match. Note names are right either way.
    pub subharmonic_check: f32,
    /// 1 = continuous pitch output for the tuner, 0 = note events only.
    pub tuner_mode: f32,
    /// 1 = also report a new note when the pitch moves to another semitone without
    /// a detectable pick (fast playing where loudness barely changes). Also catches
    /// slides and hammer-ons.
    pub pitch_change_notes: f32,
    /// A pitch change only counts if the sound is at most this many dB quieter than
    /// the last note (so a string left ringing after you lift a finger is ignored).
    pub pitch_change_db: f32,
    /// Gain applied to the input before anything else, dB.
    pub input_gain_db: f32,
    /// A pick that gives the same note as the previous pick within this time, ms, is
    /// treated as part of that pick (pick scrape before the real attack, or a level
    /// wobble) and reported as `Repeat` instead of `Note`. 0 = off.
    pub repeat_ms: f32,
    /// 1 = other strings are left ringing under each note, and a chord may be strummed
    /// (the Chords drill). Notes are then read as `ringing.rs` does it; of the settings
    /// above only the reference pitch, range, gate and gain still count.
    pub ringing: f32,
    /// The chord asked for, as MIDI notes, 0 = none: a strum is compared with it.
    pub chord1: f32,
    pub chord2: f32,
    pub chord3: f32,
    pub chord4: f32,
    pub chord5: f32,
    pub chord6: f32,
}

impl Default for Params {
    fn default() -> Self {
        Self {
            a4_hz: 440.0,
            min_freq_hz: 70.0,
            max_freq_hz: 1400.0,
            gate_db: -60.0,
            onset_db: 7.0,
            onset_bands: 1.0,
            onset_fast_ms: 2.0,
            onset_slow_ms: 40.0,
            min_gap_ms: 40.0,
            attack_skip_ms: 3.0,
            // Strict, to ignore fret-hand noise: sliding along the neck squeaks loudly and
            // briefly at a pitch (46 false notes in example-string-noise.wav at 0.15, 4 at
            // 0.03). Clean single notes read 0.97+ within a few hops and are unaffected;
            // the cost is notes picked while other strings ring, which may be dropped.
            // RINGING_TOLERANT_YIN_THRESHOLD is the setting for that style of playing.
            yin_threshold: 0.03,
            confirmations: 3.0,
            hop_ms: 2.5,
            max_wait_ms: 150.0,
            subharmonic_check: 0.0,
            tuner_mode: 0.0,
            pitch_change_notes: 1.0,
            pitch_change_db: 6.0,
            input_gain_db: 0.0,
            repeat_ms: 120.0,
            ringing: 0.0,
            chord1: 0.0,
            chord2: 0.0,
            chord3: 0.0,
            chord4: 0.0,
            chord5: 0.0,
            chord6: 0.0,
        }
    }
}

/// Pitch strictness that copes with other strings ringing under a new note (the old
/// default). Not used by the detector; the tests and the Settings help refer to it.
pub const RINGING_TOLERANT_YIN_THRESHOLD: f32 = 0.15;

impl Params {
    /// Wire order for the flat array form. Matches the field order above.
    pub const KEYS: [&'static str; 27] = [
        "a4Hz",
        "minFreqHz",
        "maxFreqHz",
        "gateDb",
        "onsetDb",
        "onsetBands",
        "onsetFastMs",
        "onsetSlowMs",
        "minGapMs",
        "attackSkipMs",
        "yinThreshold",
        "confirmations",
        "hopMs",
        "maxWaitMs",
        "subharmonicCheck",
        "tunerMode",
        "pitchChangeNotes",
        "pitchChangeDb",
        "inputGainDb",
        "repeatMs",
        "ringing",
        "chord1",
        "chord2",
        "chord3",
        "chord4",
        "chord5",
        "chord6",
    ];
    pub const COUNT: usize = Self::KEYS.len();

    /// The chord asked for.
    pub fn chord(&self) -> impl Iterator<Item = i32> {
        [self.chord1, self.chord2, self.chord3, self.chord4, self.chord5, self.chord6].into_iter().filter(|m| *m > 0.0).map(|m| m as i32)
    }

    pub fn to_array(&self) -> [f32; Self::COUNT] {
        [
            self.a4_hz,
            self.min_freq_hz,
            self.max_freq_hz,
            self.gate_db,
            self.onset_db,
            self.onset_bands,
            self.onset_fast_ms,
            self.onset_slow_ms,
            self.min_gap_ms,
            self.attack_skip_ms,
            self.yin_threshold,
            self.confirmations,
            self.hop_ms,
            self.max_wait_ms,
            self.subharmonic_check,
            self.tuner_mode,
            self.pitch_change_notes,
            self.pitch_change_db,
            self.input_gain_db,
            self.repeat_ms,
            self.ringing,
            self.chord1,
            self.chord2,
            self.chord3,
            self.chord4,
            self.chord5,
            self.chord6,
        ]
    }

    pub fn from_array(a: &[f32; Self::COUNT]) -> Self {
        Self {
            a4_hz: a[0],
            min_freq_hz: a[1],
            max_freq_hz: a[2],
            gate_db: a[3],
            onset_db: a[4],
            onset_bands: a[5],
            onset_fast_ms: a[6],
            onset_slow_ms: a[7],
            min_gap_ms: a[8],
            attack_skip_ms: a[9],
            yin_threshold: a[10],
            confirmations: a[11],
            hop_ms: a[12],
            max_wait_ms: a[13],
            subharmonic_check: a[14],
            tuner_mode: a[15],
            pitch_change_notes: a[16],
            pitch_change_db: a[17],
            input_gain_db: a[18],
            repeat_ms: a[19],
            ringing: a[20],
            chord1: a[21],
            chord2: a[22],
            chord3: a[23],
            chord4: a[24],
            chord5: a[25],
            chord6: a[26],
        }
    }

    /// Clamp every field into a safe range. NaN falls back to the default.
    pub fn sanitized(self) -> Self {
        let d = Self::default();
        fn c(v: f32, lo: f32, hi: f32, def: f32) -> f32 {
            if v.is_finite() {
                v.clamp(lo, hi)
            } else {
                def
            }
        }
        let min_freq_hz = c(self.min_freq_hz, crate::MIN_FREQ_FLOOR_HZ, 1000.0, d.min_freq_hz);
        Self {
            a4_hz: c(self.a4_hz, 400.0, 480.0, d.a4_hz),
            min_freq_hz,
            max_freq_hz: c(self.max_freq_hz, min_freq_hz * 2.0, 4000.0, d.max_freq_hz),
            gate_db: c(self.gate_db, -100.0, 0.0, d.gate_db),
            onset_db: c(self.onset_db, 0.5, 30.0, d.onset_db),
            onset_bands: if self.onset_bands >= 0.5 { 1.0 } else { 0.0 },
            onset_fast_ms: c(self.onset_fast_ms, 0.2, 20.0, d.onset_fast_ms),
            onset_slow_ms: c(self.onset_slow_ms, 5.0, 500.0, d.onset_slow_ms),
            min_gap_ms: c(self.min_gap_ms, 5.0, 1000.0, d.min_gap_ms),
            attack_skip_ms: c(self.attack_skip_ms, 0.0, 50.0, d.attack_skip_ms),
            yin_threshold: c(self.yin_threshold, 0.01, 0.9, d.yin_threshold),
            confirmations: c(self.confirmations.round(), 1.0, 8.0, d.confirmations),
            hop_ms: c(self.hop_ms, 0.5, 20.0, d.hop_ms),
            max_wait_ms: c(self.max_wait_ms, 20.0, 1000.0, d.max_wait_ms),
            subharmonic_check: if self.subharmonic_check >= 0.5 { 1.0 } else { 0.0 },
            tuner_mode: if self.tuner_mode >= 0.5 { 1.0 } else { 0.0 },
            pitch_change_notes: if self.pitch_change_notes >= 0.5 { 1.0 } else { 0.0 },
            pitch_change_db: c(self.pitch_change_db, 0.0, 40.0, d.pitch_change_db),
            input_gain_db: c(self.input_gain_db, -40.0, 40.0, d.input_gain_db),
            repeat_ms: c(self.repeat_ms, 0.0, 1000.0, d.repeat_ms),
            ringing: if self.ringing >= 0.5 { 1.0 } else { 0.0 },
            chord1: c(self.chord1.round(), 0.0, 127.0, 0.0),
            chord2: c(self.chord2.round(), 0.0, 127.0, 0.0),
            chord3: c(self.chord3.round(), 0.0, 127.0, 0.0),
            chord4: c(self.chord4.round(), 0.0, 127.0, 0.0),
            chord5: c(self.chord5.round(), 0.0, 127.0, 0.0),
            chord6: c(self.chord6.round(), 0.0, 127.0, 0.0),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn array_round_trip() {
        let p = Params::default();
        assert_eq!(Params::from_array(&p.to_array()), p);
    }

    #[test]
    fn sanitize_fixes_nan_and_ranges() {
        let mut p = Params::default();
        p.a4_hz = f32::NAN;
        p.min_freq_hz = 1.0;
        p.confirmations = 2.6;
        let s = p.sanitized();
        assert_eq!(s.a4_hz, 440.0);
        assert_eq!(s.min_freq_hz, crate::MIN_FREQ_FLOOR_HZ);
        assert_eq!(s.confirmations, 3.0);
    }
}
