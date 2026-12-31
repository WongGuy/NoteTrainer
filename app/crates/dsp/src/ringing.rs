//! Notes and chords picked while other strings ring on, for the Chords drill.
//!
//! YIN looks for one period, and several strings together have none. This compares the
//! spectrum just after a pick with the one just before it instead: what is ringing is in
//! both, so what is left is what was picked.
//!
//! - **Picks**: a jump of the short-time spectrum, averaged over frequency in dB.
//! - **Reading**: how much of the difference lies on one note's harmonics, however loud each
//!   of them is, so it doesn't matter how the guitar sounds, less what another note has
//!   beside them. After [`WINDOWS`]`[0]` of sound that usually settles it. If not, it takes a
//!   longer look, twice: a note after all, or a strum.
//! - **Strums**: too many notes in too little time to read one by one for certain, but the
//!   drill knows which chord it asked for. The question is whether that chord explains the
//!   sound better than every near miss (a note one or two frets off, the shape a fret off),
//!   and whether each of its strings can be heard. A strum that is neither clearly
//!   right nor clearly wrong is [`Heard::Unsure`].
//! - **Any of many**: a chart leaves the shape to the player, so there the strum is compared
//!   with every way to play the chord ([`Chords`]) and the near misses of those that explain it
//!   best, a few in each frame so that no block takes long. Ways that differ only in octaves
//!   fit about equally well, as a note's harmonics hold all of those of the one an octave up.
//!   Between them it is the harmonics only some of them have that decide.
//!
//! Developed on a recorded guitar, which [`HARMONICS`] are from (see
//! `examples/score_chords.rs`), and checked on a brighter one (`tests/ringing.rs`). Runs at about 12 kHz. Never allocates after `new`.

/// Notes in a chord, at most.
pub const CHORD_MAX: usize = 6;

/// Ways to play one chord, at most.
pub const CHORDS_MAX: usize = 64;

/// Every way to play the chord asked for, where the player may pick one.
#[derive(Clone, Copy, Debug)]
pub struct Chords {
    /// Each list's own: reported with the one that was heard, so that it is looked up in the right list. 0: none.
    pub id: u32,
    len: usize,
    /// MIDI notes; 0 = none.
    notes: [[u8; CHORD_MAX]; CHORDS_MAX],
}

impl Chords {
    pub const NONE: Self = Self { id: 0, len: 0, notes: [[0; CHORD_MAX]; CHORDS_MAX] };

    /// Those over the most there can be, and their notes over the most, are left out.
    pub fn new<'a>(id: u32, chords: impl Iterator<Item = &'a [u8]>) -> Self {
        let mut all = Self { id, ..Self::NONE };
        for (to, from) in all.notes.iter_mut().zip(chords) {
            to.iter_mut().zip(from).for_each(|(t, f)| *t = *f);
            all.len += 1;
        }
        all
    }

    /// As one row after another of [`CHORD_MAX`] notes.
    pub fn from_rows(id: u32, rows: &[u8]) -> Self {
        Self::new(id, rows.chunks_exact(CHORD_MAX))
    }

    fn get(&self, i: usize) -> impl Iterator<Item = i32> + '_ {
        self.notes[i].iter().filter(|m| **m > 0).map(|m| *m as i32 - LOW)
    }
}

/// Lowest MIDI note told apart, and how many from there.
const LOW: i32 = 38;
const NOTES: usize = 52;
const HARMONIC_COUNT: usize = 16;
/// How loud each harmonic of a strummed note is about, every 4 semitones from [`LOW`].
const HARMONICS: [[f32; HARMONIC_COUNT]; 14] = [
    [0.774, 0.582, 0.241, 0.031, 0.016, 0.014, 0.017, 0.014, 0.035, 0.017, 0.004, 0.002, 0.005, 0.006, 0.020, 0.012],
    [0.798, 0.563, 0.209, 0.030, 0.015, 0.015, 0.018, 0.018, 0.026, 0.015, 0.004, 0.004, 0.008, 0.006, 0.012, 0.007],
    [0.851, 0.490, 0.179, 0.030, 0.012, 0.015, 0.020, 0.025, 0.024, 0.015, 0.007, 0.007, 0.013, 0.009, 0.007, 0.004],
    [0.872, 0.441, 0.195, 0.037, 0.012, 0.020, 0.031, 0.037, 0.035, 0.019, 0.009, 0.010, 0.019, 0.013, 0.008, 0.006],
    [0.889, 0.410, 0.179, 0.040, 0.018, 0.032, 0.046, 0.041, 0.036, 0.017, 0.008, 0.012, 0.017, 0.011, 0.007, 0.006],
    [0.892, 0.419, 0.148, 0.041, 0.025, 0.033, 0.044, 0.033, 0.026, 0.012, 0.005, 0.008, 0.007, 0.004, 0.003, 0.002],
    [0.876, 0.452, 0.144, 0.041, 0.036, 0.035, 0.039, 0.033, 0.027, 0.011, 0.006, 0.005, 0.004, 0.002, 0.001, 0.001],
    [0.890, 0.428, 0.120, 0.051, 0.054, 0.039, 0.043, 0.033, 0.026, 0.012, 0.008, 0.004, 0.004, 0.003, 0.000, 0.000],
    [0.913, 0.380, 0.086, 0.060, 0.071, 0.055, 0.034, 0.026, 0.017, 0.008, 0.005, 0.002, 0.002, 0.002, 0.000, 0.000],
    [0.921, 0.364, 0.063, 0.052, 0.076, 0.072, 0.023, 0.017, 0.008, 0.003, 0.002, 0.001, 0.001, 0.001, 0.000, 0.000],
    [0.925, 0.362, 0.053, 0.038, 0.071, 0.065, 0.017, 0.011, 0.004, 0.001, 0.001, 0.000, 0.000, 0.000, 0.000, 0.000],
    [0.931, 0.352, 0.043, 0.028, 0.067, 0.047, 0.013, 0.007, 0.002, 0.000, 0.000, 0.000, 0.000, 0.000, 0.000, 0.000],
    [0.936, 0.341, 0.036, 0.024, 0.066, 0.034, 0.012, 0.005, 0.001, 0.000, 0.000, 0.000, 0.000, 0.000, 0.000, 0.000],
    [0.938, 0.336, 0.033, 0.023, 0.066, 0.029, 0.012, 0.004, 0.001, 0.000, 0.000, 0.000, 0.000, 0.000, 0.000, 0.000],
];
/// Stiff strings sound their harmonics sharp by this much.
const INHARMONICITY: f32 = 6e-5;

/// Spectrum size, and the range of it that is compared, Hz.
const FFT: usize = 4096;
const FROM_HZ: f32 = 60.0;
const TO_HZ: f32 = 5000.0;
/// How far around a harmonic its window's shape is drawn, bins.
const LOBE: usize = 160;

/// Sound after a pick that is looked at, ms: at first, when that shows a second note, and for a strum.
const WINDOWS: [f32; 3] = [50.0, 75.0, 150.0];
/// Left out after a pick (its noise), and before it, ms.
const SKIP_MS: f32 = 3.0;
const BEFORE_MS: f32 = 2.0;
/// How clearly one note it has to be after each of them.
const ONE_NOTE: [f32; 3] = [0.8, 0.74, 0.62];
/// How far under the chord asked for a note is still listened for, semitones. The drill counts none lower.
const BELOW: i32 = 2;
/// Harmonics that tell which note it is, and all that are then counted as its own.
const TELLING: usize = 16;
const OWN: usize = 50;
/// A note's odd harmonics, and those that aren't every third, carry at least this share of
/// it. Less, and it is the note an octave (or a twelfth) up.
const SHARE: f32 = 0.3;
/// A note mostly has at least this much of the sound at its fundamental. Without it, it takes
/// the longest look to be sure: a strum has something near every harmonic of a note far below it.
const FUNDAMENTAL: f32 = 0.01;
/// How much more of the sound the note an octave down has to hold to be the one after all.
const BRIGHTER: f32 = 1.7;

/// Pick detection: frames of this many samples, this far apart.
const FRAME: usize = 128;
const HOP: usize = 32;
/// Rise that is a pick, dB, and how much stronger another has to be to count as the real one.
const PICK_DB: f32 = 2.5;
const STRONGER: f32 = 1.3;
/// Attacks this close are one: a scrape before the pick, or the strings of a strum, ms.
const TOGETHER_MS: f32 = 60.0;
/// The same note again within this is the same pick, ms.
const AGAIN_MS: f32 = 120.0;
/// Notes picked this shortly before a strum are its first strings, ms.
const FIRST_STRINGS_MS: f32 = 300.0;

/// A strum is right if no near miss explains it better, and each string adds at least this much.
const SOUNDED: f32 = 0.006;
/// It is wrong if a near miss explains it better by this much, leaving no more than this unexplained.
const WRONG: f32 = 0.08;
const EXPLAINED: f32 = 0.3;

/// With many ways to play it, each note more has to explain at least this much, or fewer do.
const PER_NOTE: f32 = 0.02;
/// The ways that explain a strum best, whose near misses it is compared with.
const CLOSEST: usize = 8;
/// Among ways with the same notes in other octaves, how much sound at harmonics that a way
/// doesn't have counts against it, next to how well it fits. Fit says little there: it goes
/// by how loud each harmonic was on the recorded guitar.
const OTHER_OCTAVE: f32 = 10.0;
/// The lowest bins, up to about 1.5 kHz, are looked at for that, this far around a harmonic
/// (in widths of the window's peak).
const LINE_BINS: usize = 512;
const LINE_WIDTH: f32 = 1.6;
/// Fits tried in each frame.
const PER_FRAME: usize = 12;

const HISTORY: usize = 8192;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Heard {
    Note { midi: i32, clarity: f32 },
    /// The same pick as the note before.
    Again { midi: i32, clarity: f32 },
    /// The chord asked for, all of it.
    Chord,
    /// This one of the ways to play it.
    Way { index: usize },
    /// That chord but for this note.
    WrongChord { midi: i32 },
    Unsure,
}

#[derive(Clone, Copy)]
struct Wait {
    /// First attack, and the one to read from.
    first: u64,
    at: u64,
    strength: f32,
    stage: usize,
}

/// A set of the lowest `LINE_BINS`.
#[derive(Clone, Copy)]
struct Lines([u64; LINE_BINS / 64]);

impl Lines {
    const NONE: Self = Self([0; LINE_BINS / 64]);

    fn add(&mut self, bin: usize) {
        self.0[bin / 64] |= 1 << (bin % 64);
    }

    fn add_all(&mut self, other: &Lines) {
        self.0.iter_mut().zip(&other.0).for_each(|(a, b)| *a |= b);
    }

    fn has(&self, bin: usize) -> bool {
        self.0[bin / 64] >> (bin % 64) & 1 > 0
    }
}

/// A few notes, as indexes from `LOW`.
#[derive(Clone, Copy)]
struct Few {
    len: usize,
    notes: [i32; CHORD_MAX],
}

impl Few {
    const NONE: Self = Self { len: 0, notes: [0; CHORD_MAX] };

    fn new(notes: impl Iterator<Item = i32>) -> Self {
        let mut f = Self::NONE;
        for m in notes.take(CHORD_MAX) {
            f.notes[f.len] = m;
            f.len += 1;
        }
        f
    }

    fn all(&self) -> &[i32] {
        &self.notes[..self.len]
    }

    /// The same notes but for their octaves.
    fn same_but_octaves(&self, other: &Few) -> bool {
        let count = |f: &Few, pc: i32| f.all().iter().filter(|m| *m % 12 == pc).count();
        (0..12).all(|pc| count(self, pc) == count(other, pc))
    }

    /// The same notes, in any order.
    fn is(&self, other: &Few) -> bool {
        self.len == other.len && self.all().iter().all(|m| other.all().contains(m))
    }
}

/// A strum being compared with the ways to play the chord.
#[derive(Clone, Copy)]
struct Search {
    first: u64,
    b: [f32; NOTES],
    /// What it is if it is no chord: one note, with how clear.
    note: Option<(usize, f32)>,
    /// Fits tried so far: every way, then the near misses of `best`.
    done: usize,
    /// Those that explain it best so far, best first.
    best: [(f32, usize); CLOSEST],
    /// The best near miss, and the note that is wrong in it.
    miss: (f32, i32),
}

/// What the notes of a strum look like, after `WINDOWS[2]`.
struct Templates {
    /// `NOTES` rows of `bins`, each of length 1.
    rows: Vec<f32>,
    gram: Vec<f32>,
    /// Where each note's harmonics are.
    lines: [Lines; NOTES],
}

pub struct Ringing {
    fs: f32,
    /// Input samples per sample here, and the filter that makes them.
    decim: usize,
    fir: Vec<f32>,
    fir_hist: Vec<f32>,
    fir_at: usize,
    phase: usize,

    x: Vec<f32>,
    n: u64,
    levels: [[f32; FRAME / 2 + 1]; 9],
    frame_hann: Vec<f32>,
    twiddle: Vec<(f32, f32)>,
    re: Vec<f32>,
    im: Vec<f32>,

    bin0: usize,
    bins: usize,
    /// Samples in each of `WINDOWS`, and the shape one harmonic has in it.
    lens: [usize; 3],
    peaks: [Vec<f32>; 3],
    set: Templates,
    lobe: Vec<f32>,
    /// Templates are made a note at a time, so no block takes long. This many are done; strums wait for them all.
    built: usize,
    a4: f32,
    diff: Vec<f32>,
    /// How much of a harmonic there is at each bin of `diff`.
    peak_at: Vec<f32>,

    wait: Option<Wait>,
    chord: [i32; CHORD_MAX],
    chord_len: usize,
    /// Every way to play the chord, where the player picks one.
    ways: [Few; CHORDS_MAX],
    ways_len: usize,
    ways_id: u32,
    search: Option<Search>,
    /// Lowest note of the range set, and the lowest listened for with what is asked.
    least: usize,
    lo: usize,
    hi: usize,
    floor_db: f32,
    /// When each note was last heard.
    last: [u64; NOTES],
}

impl Ringing {
    /// `rate`: of the samples it will be given, 44.1 to 64 kHz (or less).
    pub fn new(rate: f32) -> Self {
        let decim = ((rate / 12_000.0).round() as usize).max(1);
        let fs = rate / decim as f32;
        // Windowed sinc, cut off a little under half the new rate.
        let half = 16 * decim as i32;
        let mut fir: Vec<f32> = (-half..=half)
            .map(|i| {
                let t = i as f32 / decim as f32 * 0.9;
                let sinc = if i == 0 { 1.0 } else { (core::f32::consts::PI * t).sin() / (core::f32::consts::PI * t) };
                sinc * (0.54 + 0.46 * (core::f32::consts::PI * i as f32 / half as f32).cos())
            })
            .collect();
        let sum: f32 = fir.iter().sum();
        fir.iter_mut().for_each(|v| *v /= sum);
        let bin = fs / FFT as f32;
        let bin0 = (FROM_HZ / bin) as usize;
        let bins = ((TO_HZ.min(0.45 * fs) / bin) as usize) - bin0;
        let lens = WINDOWS.map(|ms| (ms * fs / 1000.0) as usize);
        let twiddle: Vec<(f32, f32)> = (0..FFT / 2)
            .map(|k| {
                let (s, c) = (-2.0 * core::f32::consts::PI * k as f32 / FFT as f32).sin_cos();
                (c, s)
            })
            .collect();
        let peaks = lens.map(|len| {
            let (mut re, mut im) = (vec![0.0; FFT], vec![0.0; FFT]);
            re.iter_mut().take(len).enumerate().for_each(|(i, v)| *v = hann(i, len));
            fft(&mut re, &mut im, &twiddle);
            // The main lobe, square-rooted as `diff` is.
            let half = 2 * FFT as i32 / len as i32;
            let mut p: Vec<f32> = (-half..=half).map(|i| re[i.unsigned_abs() as usize].hypot(im[i.unsigned_abs() as usize]).sqrt()).collect();
            let norm = 1.0 / dot(&p, &p).sqrt();
            p.iter_mut().for_each(|v| *v *= norm);
            p
        });
        Self {
            fs,
            decim,
            fir_hist: vec![0.0; fir.len()],
            fir,
            fir_at: 0,
            phase: 0,
            x: vec![0.0; HISTORY],
            n: 0,
            levels: [[0.0; FRAME / 2 + 1]; 9],
            frame_hann: (0..FRAME).map(|i| hann(i, FRAME)).collect(),
            twiddle,
            re: vec![0.0; FFT],
            im: vec![0.0; FFT],
            bin0,
            bins,
            lens,
            peaks,
            set: Templates { rows: vec![0.0; NOTES * bins], gram: vec![0.0; NOTES * NOTES], lines: [Lines::NONE; NOTES] },
            lobe: vec![0.0; LOBE + 2],
            built: 0,
            a4: 440.0,
            diff: vec![0.0; bins],
            peak_at: vec![0.0; bins],
            wait: None,
            chord: [0; CHORD_MAX],
            chord_len: 0,
            ways: [Few::NONE; CHORDS_MAX],
            ways_len: 0,
            ways_id: 0,
            search: None,
            least: 0,
            lo: 0,
            hi: NOTES,
            floor_db: -59.0,
            last: [0; NOTES],
        }
    }

    /// Never allocates. `chord`: the MIDI notes asked for; those out of range are left out.
    pub fn configure(&mut self, a4: f32, min_hz: f32, max_hz: f32, gate_db: f32, chord: impl Iterator<Item = i32>) {
        if a4 != self.a4 {
            self.a4 = a4;
            self.built = 0;
        }
        let index = |hz: f32| crate::hz_to_midi(hz, a4) - LOW as f32;
        self.least = index(min_hz).ceil().clamp(0.0, NOTES as f32 - 1.0) as usize;
        self.hi = (index(max_hz).floor() + 1.0).clamp(self.least as f32 + 1.0, NOTES as f32) as usize;
        self.floor_db = gate_db + 1.0;
        self.chord_len = 0;
        for m in chord.take(CHORD_MAX) {
            // Room for a near miss on either side.
            if m >= LOW + 2 && m < LOW + NOTES as i32 - 2 {
                self.chord[self.chord_len] = m - LOW;
                self.chord_len += 1;
            }
        }
        self.listen_from();
    }

    /// Never allocates. Every way to play the chord asked for; with none, it is the one in `configure`.
    /// The same list again (by its id) changes nothing.
    pub fn set_ways(&mut self, chords: &Chords) {
        if chords.id == self.ways_id {
            return;
        }
        self.ways_id = chords.id;
        self.ways_len = chords.len;
        for (i, w) in self.ways[..chords.len].iter_mut().enumerate() {
            *w = Few::new(chords.get(i));
            if w.all().iter().any(|m| *m < 2 || *m >= NOTES as i32 - 2) {
                *w = Few::NONE;
            }
        }
        self.search = None;
        self.listen_from();
    }

    /// Which of the lists given to `set_ways` it has now.
    pub fn ways_id(&self) -> u32 {
        self.ways_id
    }

    /// A strum can look like one note far below it, which has a harmonic near everything.
    fn listen_from(&mut self) {
        let ways = self.ways[..self.ways_len].iter().flat_map(|w| w.all()).copied();
        let chord = self.chord[..self.chord_len].iter().map(|m| m - BELOW);
        // Of the many ways the lowest is lower than most, so nothing is under it.
        self.lo = ways.chain(chord).min().map_or(self.least, |m| self.least.max(m.max(0) as usize).min(self.hi - 1));
    }

    pub fn reset(&mut self) {
        self.wait = None;
        self.search = None;
        self.x.fill(0.0);
        self.fir_hist.fill(0.0);
        self.levels = [[0.0; FRAME / 2 + 1]; 9];
        self.last = [0; NOTES];
    }

    fn samples(&self, ms: f32) -> u64 {
        (ms * self.fs / 1000.0) as u64
    }

    /// The next input sample. Something heard comes with how many input samples ago it was picked.
    #[inline]
    pub fn push(&mut self, v: f32) -> Option<(u64, Heard)> {
        let len = self.fir.len();
        self.fir_hist[self.fir_at] = v;
        self.fir_at = (self.fir_at + 1) % len;
        self.phase += 1;
        if self.phase < self.decim {
            return None;
        }
        self.phase = 0;
        let (new, old) = self.fir_hist.split_at(self.fir_at);
        let y: f32 = old.iter().chain(new).zip(&self.fir).map(|(a, b)| a * b).sum();
        self.x[self.n as usize % HISTORY] = y;
        self.n += 1;
        if self.n % HOP as u64 != 0 || self.n < FRAME as u64 {
            return None;
        }
        self.frame()
    }

    fn frame(&mut self) -> Option<(u64, Heard)> {
        let rise = self.rise();
        if self.built < NOTES {
            self.build();
        }
        let ago = |s: &Self, first: u64| (s.n - first) * s.decim as u64 + s.fir.len() as u64 / 2;
        let mut out = None;
        if let Some(s) = self.search {
            out = self.compare(s).map(|h| (ago(self, s.first), h));
        } else if let Some(w) = self.wait {
            let need = self.samples(SKIP_MS) + self.lens[w.stage] as u64;
            if self.n >= w.at + need {
                out = self.read(w).map(|h| (ago(self, w.first), h));
            }
        }
        if rise >= PICK_DB {
            let at = self.n - HOP as u64;
            match &mut self.wait {
                None => self.wait = Some(Wait { first: at, at, strength: rise, stage: 0 }),
                Some(w) => {
                    // Still the same attack building up, or a stronger one after it.
                    if w.stage < 2 && (rise > w.strength * STRONGER || (rise > w.strength && at - w.at <= 3 * HOP as u64)) {
                        if at - w.first > (TOGETHER_MS * self.fs / 1000.0) as u64 {
                            w.first = at;
                        }
                        w.at = at;
                        w.strength = rise;
                        w.stage = 0;
                    }
                }
            }
        }
        out
    }

    /// How much the spectrum rose over the last few frames, dB.
    fn rise(&mut self) -> f32 {
        let start = self.n - FRAME as u64;
        for i in 0..FRAME {
            self.re[i] = self.x[(start as usize + i) % HISTORY] * self.frame_hann[i];
            self.im[i] = 0.0;
        }
        fft(&mut self.re[..FRAME], &mut self.im[..FRAME], &self.twiddle);
        let k = (self.n / HOP as u64) as usize;
        let mut now = [0.0f32; FRAME / 2 + 1];
        let mut sum = 0.0;
        for (b, v) in now.iter_mut().enumerate() {
            *v = 10.0 * (self.re[b] * self.re[b] + self.im[b] * self.im[b] + 1e-7).log10();
            if b >= 2 {
                let before = [4, 6, 8].map(|d| self.levels[(k + 9 - d) % 9][b]);
                sum += (*v - before[0].max(before[1]).max(before[2])).max(0.0);
            }
        }
        self.levels[k % 9] = now;
        sum / (FRAME / 2 - 1) as f32
    }

    /// Read the pick waited for. None: not yet, or nothing there.
    fn read(&mut self, w: Wait) -> Option<Heard> {
        let level = self.difference(w);
        self.wait = None;
        if level < self.floor_db {
            return None;
        }
        let (j, clarity, fundamental) = self.one_note(w.stage);
        #[cfg(feature = "trace")]
        eprintln!("pick {:.3}s stage {} note {} clear {clarity:.3} level {level:.1}", w.first as f32 / self.fs, w.stage, j as i32 + LOW);
        let sure = clarity >= ONE_NOTE[w.stage] && (w.stage == 2 || fundamental >= FUNDAMENTAL);
        if w.stage < 2 && !sure {
            self.wait = Some(Wait { stage: w.stage + 1, ..w });
            return None;
        }
        if w.stage == 2 && self.ways_len > 0 && self.built == NOTES {
            self.search = Some(Search {
                first: w.first,
                b: self.on_templates(),
                note: sure.then_some((j, clarity)),
                done: 0,
                best: [(f32::INFINITY, 0); CLOSEST],
                miss: (f32::INFINITY, 0),
            });
            return None;
        }
        if w.stage == 2 {
            let strum = self.judge(w);
            if strum == Heard::Chord || !sure {
                return Some(strum);
            }
        }
        Some(self.note(w.first, j, clarity))
    }

    fn note(&mut self, first: u64, j: usize, clarity: f32) -> Heard {
        let midi = j as i32 + LOW;
        let again = self.last[j] > 0 && first < self.last[j] + self.samples(AGAIN_MS);
        self.last[j] = first;
        if again {
            Heard::Again { midi, clarity }
        } else {
            Heard::Note { midi, clarity }
        }
    }

    /// How much of the sound is like each note's.
    fn on_templates(&self) -> [f32; NOTES] {
        let mut b = [0.0f32; NOTES];
        for (v, row) in b.iter_mut().zip(self.set.rows.chunks_exact(self.bins)) {
            *v = dot(&self.diff, row);
        }
        b
    }

    /// A string picked just before was ringing already, so it doesn't stand out.
    fn early(&self, first: u64, m: i32) -> bool {
        self.last[m as usize] > 0 && first < self.last[m as usize] + self.samples(FIRST_STRINGS_MS)
    }

    /// Compare a strum with a few more. Some once it is clear, or is clear that it won't be.
    fn compare(&mut self, mut s: Search) -> Option<Heard> {
        let score = |notes: &[i32]| misfit(&self.set.gram, &s.b, notes) + PER_NOTE * notes.iter().filter(|m| !self.early(s.first, **m)).count() as f32;
        const SHIFTS: [i32; 4] = [-2, -1, 1, 2];
        const MISSES: usize = CHORD_MAX * SHIFTS.len();
        let mut left = PER_FRAME;
        while left > 0 {
            if s.done < self.ways_len {
                let way = self.ways[s.done].all();
                if way.len() > 1 {
                    let e = score(way);
                    left -= 1;
                    let at = s.best.partition_point(|b| b.0 <= e);
                    if at < CLOSEST {
                        s.best[at..].rotate_right(1);
                        s.best[at] = (e, s.done);
                    }
                }
            } else {
                let i = s.done - self.ways_len;
                let Some(&(_, way)) = s.best.get(i / MISSES).filter(|b| b.0.is_finite()) else {
                    self.search = None;
                    return Some(self.verdict(&s));
                };
                let mut test = self.ways[way];
                let (n, shift) = (i % MISSES / SHIFTS.len(), SHIFTS[i % SHIFTS.len()]);
                if n < test.len && !self.early(s.first, test.notes[n]) {
                    let m = test.notes[n] + shift;
                    if !test.all().contains(&m) {
                        test.notes[n] = m;
                        if !self.ways[..self.ways_len].iter().any(|w| w.is(&test)) {
                            let e = score(test.all());
                            left -= 1;
                            if e < s.miss.0 {
                                s.miss = (e, m);
                            }
                        }
                    }
                }
            }
            s.done += 1;
        }
        self.search = Some(s);
        None
    }

    fn verdict(&mut self, s: &Search) -> Heard {
        let (own, index) = s.best[0];
        #[cfg(feature = "trace")]
        eprintln!("strum {:.2}s best {index} {:?} {own:.3} near miss {:.3} ({})", s.first as f32 / self.fs, self.ways[index].all().iter().map(|m| m + LOW).collect::<Vec<_>>(), s.miss.0, s.miss.1 + LOW);
        // How much of it is left unexplained says more of the guitar than of the chord.
        if own < s.miss.0 {
            return Heard::Way { index: self.right_octaves(&s.best, index) };
        }
        match s.note {
            Some((j, clarity)) => self.note(s.first, j, clarity),
            None if s.miss.0 < own - WRONG && s.miss.0 < EXPLAINED => Heard::WrongChord { midi: s.miss.1 + LOW },
            None => Heard::Unsure,
        }
    }

    /// Of the ways that explain a strum best, the one with the notes of `index` in the octaves they were played in.
    fn right_octaves(&self, best: &[(f32, usize)], index: usize) -> usize {
        let alike = || best.iter().filter(|(e, i)| e.is_finite() && self.ways[*i].same_but_octaves(&self.ways[index]));
        let lines = |way: usize| {
            let mut all = Lines::NONE;
            self.ways[way].all().iter().for_each(|m| all.add_all(&self.set.lines[*m as usize]));
            all
        };
        let mut any = Lines::NONE;
        alike().for_each(|(_, i)| any.add_all(&lines(*i)));
        let sound = || self.diff.iter().take(LINE_BINS).map(|d| d * d).enumerate();
        // What there is at none of their harmonics is noise. It is under the harmonics, too, and must not speak for the way with the most of them.
        let (sum, count) = sound().filter(|(i, _)| !any.has(*i)).fold((0.0, 0.0), |(s, n), (_, v)| (s + v, n + 1.0));
        let noise = sum / f32::max(count, 1.0);
        let cost = |(e, way): &(f32, usize)| {
            let own = lines(*way);
            e + OTHER_OCTAVE * sound().filter(|(i, _)| any.has(*i) && !own.has(*i)).map(|(_, v)| v - noise).sum::<f32>()
        };
        alike().min_by(|a, b| cost(a).total_cmp(&cost(b))).map_or(index, |b| b.1)
    }

    /// The note likeliest to have been picked, if one was, and how clearly it was that one alone, up to 1.
    /// Also how much of the sound is at its fundamental.
    fn one_note(&mut self, stage: usize) -> (usize, f32, f32) {
        let peak = &self.peaks[stage];
        let half = peak.len() / 2;
        for (i, v) in self.peak_at.iter_mut().enumerate() {
            let (from, skip) = (i.saturating_sub(half), half.saturating_sub(i));
            let to = (i + half + 1).min(self.bins);
            *v = self.diff[from..to].iter().zip(&peak[skip..]).map(|(a, b)| a * b).sum();
        }
        let bin = self.fs / FFT as f32;
        let top = (self.bin0 + self.bins) as f32 * bin - 40.0;
        // Where a note's harmonic is, Hz, and how much of it there is: strings differ in stiffness.
        let harmonic = |i: usize, h: usize| {
            let even = crate::midi_to_hz((LOW + i as i32) as f32, self.a4) * h as f32;
            let hz = even * (1.0 + INHARMONICITY * (h * h) as f32).sqrt();
            if hz >= top {
                return None;
            }
            let slack = (hz / bin * 0.006).max(1.0);
            let from = ((even / bin - slack).round() as usize).max(self.bin0) - self.bin0;
            let to = ((hz / bin + slack).round() as usize - self.bin0).min(self.bins - 1);
            let v = self.peak_at[from..=to].iter().fold(0.0f32, |m, v| m.max(*v));
            Some((hz, v * v))
        };
        let score = |i: usize, harmonics: usize| {
            let (mut all, mut odd, mut third) = (1e-9, 0.0, 0.0);
            for (h, (_, v)) in (1..=harmonics).map_while(|h| Some((h, harmonic(i, h)?))) {
                all += v;
                odd += if h % 2 > 0 { v } else { 0.0 };
                third += if h % 3 > 0 { v } else { 0.0 };
            }
            all * (odd / all / SHARE).min(1.0) * (third / all / SHARE).min(1.0)
        };
        let mut best = (self.lo, -1.0);
        for i in self.lo..self.hi {
            let s = score(i, TELLING);
            if s > best.1 {
                best = (i, s);
            }
        }
        let mut j = best.0;
        // A very bright note: its telling harmonics hold less of it than those of the note an octave up.
        if stage > 0 && j >= self.lo + 12 && score(j - 12, OWN) > score(j, OWN) * BRIGHTER {
            j -= 12;
        }
        let mut own = [0.0f32; OWN];
        let mut count = 0;
        let mut whole = 0.0;
        while let Some((hz, v)) = (count < OWN).then(|| harmonic(j, count + 1)).flatten() {
            own[count] = hz;
            whole += v;
            count += 1;
        }
        // At first glance a low note's harmonics are too wide to be told from anything else.
        let (score, own) = if stage == 0 { (best.1, &own[..count.min(TELLING)]) } else { (whole.min(1.0), &own[..count]) };
        let apart = 2.2 * self.fs / self.lens[stage] as f32;
        let beside = |i: usize| -> f32 {
            (1..=TELLING)
                .map_while(|h| harmonic(i, h))
                .filter(|(hz, _)| own.iter().all(|o| (o - hz).abs() > apart))
                .map(|(_, v)| v)
                .sum()
        };
        let other = (self.lo..self.hi).map(beside).fold(0.0, f32::max);
        (j, score - other, harmonic(j, 1).map_or(0.0, |(_, v)| v))
    }

    /// Is a strum the chord asked for?
    fn judge(&self, w: Wait) -> Heard {
        let want = &self.chord[..self.chord_len];
        if want.len() < 2 || self.built < NOTES {
            return Heard::Unsure;
        }
        let b = self.on_templates();
        let error = |notes: &[i32]| misfit(&self.set.gram, &b, notes);
        let own = error(want);
        let early = |m: i32| self.early(w.first, m);

        let mut best = (f32::INFINITY, 0);
        let mut test = [0i32; CHORD_MAX];
        let test = &mut test[..want.len()];
        for shift in [-2, -1, 1, 2] {
            for i in 0..want.len() {
                let m = want[i] + shift;
                if want.contains(&m) || early(want[i]) {
                    continue;
                }
                test.copy_from_slice(want);
                test[i] = m;
                let e = error(test);
                if e < best.0 {
                    best = (e, m);
                }
            }
            test.iter_mut().zip(want).for_each(|(t, m)| *t = m + shift);
            let e = error(test);
            if e < best.0 {
                best = (e, test[0]);
            }
        }
        #[cfg(feature = "trace")]
        {
            let least = (0..want.len()).map(|i| {
                let rest: Vec<i32> = want.iter().copied().filter(|m| *m != want[i]).collect();
                error(&rest) - own
            }).fold(1.0, f32::min);
            eprintln!("strum {:.2}s own {own:.3} near miss {:.3} margin {:.3} ({}) quietest string {least:.4}", w.first as f32 / self.fs, best.0, best.0 - own, best.1 + LOW);
        }
        if best.0 < own - WRONG && best.0 < EXPLAINED {
            return Heard::WrongChord { midi: best.1 + LOW };
        }
        let sounded = (0..want.len()).all(|i| {
            if early(want[i]) {
                return true;
            }
            let rest = &mut [0i32; CHORD_MAX][..want.len() - 1];
            rest.iter_mut().zip(want[..i].iter().chain(&want[i + 1..])).for_each(|(t, m)| *t = *m);
            error(rest) - own > SOUNDED
        });
        if sounded && own < best.0 {
            Heard::Chord
        } else {
            Heard::Unsure
        }
    }

    /// The spectrum after a pick less the one before it, square-rooted, into `diff`. Returns its level, dB.
    fn difference(&mut self, w: Wait) -> f32 {
        let len = self.lens[w.stage];
        let after = w.at + self.samples(SKIP_MS);
        let before = (w.first.saturating_sub(self.samples(BEFORE_MS))).checked_sub(len as u64);
        self.re.fill(0.0);
        self.im.fill(0.0);
        for i in 0..len {
            let h = hann(i, len) / len as f32;
            self.re[i] = self.x[(after as usize + i) % HISTORY] * h;
            self.im[i] = before.map_or(0.0, |b| self.x[(b as usize + i) % HISTORY] * h);
        }
        // Both at once: one as the real part, the other as the imaginary.
        fft(&mut self.re, &mut self.im, &self.twiddle);
        let mut power = 0.0;
        let mut sum = 0.0;
        for (i, d) in self.diff.iter_mut().enumerate() {
            let (k, m) = (self.bin0 + i, FFT - self.bin0 - i);
            let (ar, ai) = (self.re[k] + self.re[m], self.im[k] - self.im[m]);
            let (br, bi) = (self.im[k] + self.im[m], self.re[m] - self.re[k]);
            let v = 0.5 * ((ar * ar + ai * ai).sqrt() - (br * br + bi * bi).sqrt()).max(0.0);
            power += v * v;
            sum += v;
            *d = v.sqrt();
        }
        let norm = 1.0 / sum.max(1e-20).sqrt();
        self.diff.iter_mut().for_each(|d| *d *= norm);
        10.0 * (power + 1e-20).log10()
    }

    /// Make the next note's template.
    fn build(&mut self) {
        let j = self.built;
        let len = self.lens[2];
        if j == 0 {
            self.re.fill(0.0);
            self.im.fill(0.0);
            for i in 0..len {
                self.re[i] = hann(i, len) / len as f32;
            }
            fft(&mut self.re, &mut self.im, &self.twiddle);
            for (i, v) in self.lobe.iter_mut().enumerate() {
                *v = (self.re[i] * self.re[i] + self.im[i] * self.im[i]).sqrt();
            }
        }
        let set = &mut self.set;
        let (done, rest) = set.rows.split_at_mut(j * self.bins);
        let row = &mut rest[..self.bins];
        row.fill(0.0);
        let f0 = crate::midi_to_hz((LOW + j as i32) as f32, self.a4);
        let (a, t) = (j / 4, (j % 4) as f32 / 4.0);
        let lines = &mut set.lines[j];
        *lines = Lines::NONE;
        let wide = LINE_WIDTH * FFT as f32 / len as f32;
        for h in 1..=OWN {
            // Strings differ in stiffness: from not stiff at all.
            let even = f0 * h as f32;
            let stiff = even * (1.0 + INHARMONICITY * (h * h) as f32).sqrt();
            let bin = |hz: f32| hz / self.fs * FFT as f32 - self.bin0 as f32;
            let from = (bin(even) - wide).round().max(0.0) as usize;
            let to = ((bin(stiff) + wide).round() as usize).min(LINE_BINS - 1);
            (from..=to).for_each(|i| lines.add(i));
        }
        for h in 1..=HARMONIC_COUNT {
            let hz = f0 * h as f32 * (1.0 + INHARMONICITY * (h * h) as f32).sqrt();
            let loud = HARMONICS[a][h - 1] * (1.0 - t) + HARMONICS[a + 1][h - 1] * t;
            let at = hz / self.fs * FFT as f32 - self.bin0 as f32;
            let from = (at - LOBE as f32).ceil().max(0.0) as usize;
            let to = ((at + LOBE as f32) as usize).min(self.bins);
            for (i, v) in row.iter_mut().enumerate().take(to).skip(from) {
                let d = (i as f32 - at).abs();
                let k = d as usize;
                let y = loud * (self.lobe[k] + (self.lobe[k + 1] - self.lobe[k]) * (d - k as f32));
                *v += y * y;
            }
        }
        row.iter_mut().for_each(|v| *v = v.sqrt().sqrt());
        let norm = 1.0 / dot(row, row).max(1e-20).sqrt();
        row.iter_mut().for_each(|v| *v *= norm);
        for i in 0..j {
            let g = dot(&done[i * self.bins..(i + 1) * self.bins], row);
            set.gram[i * NOTES + j] = g;
            set.gram[j * NOTES + i] = g;
        }
        set.gram[j * NOTES + j] = 1.0;
        self.built += 1;
    }
}

/// How much of the sound these notes leave unexplained, 0 to 1, each as loud as fits best (but none less than silent).
fn misfit(gram: &[f32], b: &[f32; NOTES], notes: &[i32]) -> f32 {
    let mut a = [0.0f32; CHORD_MAX];
    let n = notes.len();
    let g = |i: usize, j: usize| gram[notes[i] as usize * NOTES + notes[j] as usize];
    for i in 0..n {
        a[i] = b[notes[i] as usize].max(1e-6);
    }
    let mixed = |a: &[f32; CHORD_MAX], i: usize| (0..n).map(|j| g(i, j) * a[j]).sum::<f32>();
    for _ in 0..60 {
        let old = a;
        for i in 0..n {
            a[i] = old[i] * b[notes[i] as usize].max(0.0) / (mixed(&old, i) + 1e-12);
        }
    }
    (0..n).fold(1.0, |e, i| e + a[i] * (mixed(&a, i) - 2.0 * b[notes[i] as usize]))
}

fn hann(i: usize, len: usize) -> f32 {
    0.5 - 0.5 * (2.0 * core::f32::consts::PI * (i + 1) as f32 / (len + 1) as f32).cos()
}

/// Independent sums, so the compiler can vectorise it.
fn dot(a: &[f32], b: &[f32]) -> f32 {
    let mut acc = [0.0f32; 8];
    let (ca, cb) = (a.chunks_exact(8), b.chunks_exact(8));
    let rest: f32 = ca.remainder().iter().zip(cb.remainder()).map(|(x, y)| x * y).sum();
    for (x, y) in ca.zip(cb) {
        for k in 0..8 {
            acc[k] += x[k] * y[k];
        }
    }
    acc.iter().sum::<f32>() + rest
}

/// In-place radix-2, for any power of two up to twice the twiddles.
fn fft(re: &mut [f32], im: &mut [f32], twiddle: &[(f32, f32)]) {
    let n = re.len();
    let shift = usize::BITS - n.trailing_zeros();
    for i in 0..n {
        let j = i.reverse_bits() >> shift;
        if j > i {
            re.swap(i, j);
            im.swap(i, j);
        }
    }
    let mut size = 2;
    while size <= n {
        let half = size / 2;
        let step = twiddle.len() * 2 / size;
        for start in (0..n).step_by(size) {
            for k in 0..half {
                let (c, s) = twiddle[k * step];
                let (p, q) = (start + k, start + k + half);
                let (tr, ti) = (re[q] * c - im[q] * s, re[q] * s + im[q] * c);
                re[q] = re[p] - tr;
                im[q] = im[p] - ti;
                re[p] += tr;
                im[p] += ti;
            }
        }
        size *= 2;
    }
}
