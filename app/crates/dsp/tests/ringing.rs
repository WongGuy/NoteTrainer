//! The Chords drill's way of listening (`ringing`), on synthesized strings: brighter than
//! the guitar it was developed on, and each chord rings on into the next.

use nt_dsp::synth::{GuitarSynth, Rng};
use nt_dsp::{midi_to_hz, Chords, Detector, Event, EventKind, Params};

/// Chords as the drill asks for them, low to high; one string each from the low E up, 0 = not played.
const CHORDS: [[i32; 6]; 8] = [
    [43, 0, 53, 58, 62, 0],
    [0, 48, 52, 59, 62, 0],
    [0, 50, 57, 60, 65, 0],
    [0, 0, 53, 60, 64, 69],
    [46, 0, 56, 62, 65, 0],
    [0, 49, 0, 59, 63, 68],
    [45, 52, 55, 61, 0, 0],
    [0, 0, 56, 63, 66, 71],
];

struct Guitar {
    sr: f32,
    synth: GuitarSynth,
    det: Detector,
    params: Params,
    rng: Rng,
    heard: Vec<Event>,
}

impl Guitar {
    fn new(sr: f32, seed: u64) -> Self {
        let params = Params { ringing: 1.0, ..Params::default() };
        let mut synth = GuitarSynth::new(sr, 6, seed);
        synth.noise_amp = 1e-4;
        let mut g = Self { sr, synth, det: Detector::new(sr, params), params, rng: Rng::new(seed), heard: Vec::new() };
        g.wait(0.6);
        g
    }

    fn wait(&mut self, seconds: f32) {
        let mut buf = [0.0; 128];
        for _ in 0..(seconds * self.sr / 128.0) as usize {
            self.synth.render(&mut buf);
            self.det.process(&buf);
            self.heard.extend(self.det.events().iter().filter(|e| e.kind != EventKind::Onset));
        }
    }

    fn pick(&mut self, string: usize, midi: i32) {
        let amp = 0.25 + 0.1 * self.rng.next_f32();
        self.synth.pluck(string, midi_to_hz(midi as f32, 440.0), amp);
    }

    fn ask(&mut self, chord: &[i32; 6]) {
        let mut a = self.params.to_array();
        for (i, m) in chord.iter().enumerate() {
            a[Params::COUNT - 6 + i] = *m as f32;
        }
        self.det.set_params(Params::from_array(&a));
    }

    fn take(&mut self) -> Vec<(EventKind, i32)> {
        self.heard.drain(..).map(|e| (e.kind, e.midi.round() as i32)).collect()
    }
}

#[test]
fn picked_one_by_one() {
    for sr in [44_100.0, 48_000.0, 96_000.0, 192_000.0] {
        let (mut played, mut heard, mut wrong, mut slow) = (0, 0, Vec::new(), 0.0f32);
        for seed in 1..=3 {
            let mut g = Guitar::new(sr, seed);
            for chord in &CHORDS {
                g.ask(chord);
                for (string, &midi) in chord.iter().enumerate().filter(|(_, m)| **m > 0) {
                    let at = g.det.frame_pos();
                    g.pick(string, midi);
                    g.wait(0.35);
                    played += 1;
                    for e in g.heard.drain(..) {
                        if e.kind == EventKind::Note && e.midi.round() as i32 == midi {
                            heard += 1;
                            slow = slow.max((e.emit_frame - at) as f32 * 1000.0 / sr);
                            let off = (e.onset_frame as f32 - at as f32) * 1000.0 / sr;
                            assert!(off.abs() < 12.0, "picked {off:.1} ms from when it was");
                        } else {
                            wrong.push((midi, e.kind, e.midi));
                        }
                    }
                }
            }
        }
        println!("{sr} Hz: {heard} of {played} heard, slowest {slow:.0} ms, besides them {wrong:?}");
        // (The higher the rate, the more of the synthesized strings is noise.)
        assert!(heard * 100 >= played * 95, "{sr} Hz");
        assert!(wrong.iter().filter(|w| w.1 != EventKind::Unpitched).count() * 100 <= played, "{sr} Hz");
    }
}

#[test]
fn strummed() {
    let (mut right, mut told_wrong, mut passed, mut n) = (0, 0, 0, 0);
    for seed in 1..=4 {
        for near in [0, -1, 1, 2] {
            let mut g = Guitar::new(48_000.0, seed);
            for (c, chord) in CHORDS.iter().enumerate() {
                let mut asked = *chord;
                let strings: Vec<usize> = (0..6).filter(|s| chord[*s] > 0).collect();
                asked[strings[(c + seed as usize) % strings.len()]] += near;
                g.ask(&asked);
                for &s in &strings {
                    g.pick(s, chord[s]);
                    g.wait(0.008);
                }
                g.wait(0.9);
                let got = g.take();
                let is = |k| got.iter().any(|e| e.0 == k);
                if near == 0 {
                    n += 1;
                    right += is(EventKind::Chord) as usize;
                    told_wrong += (is(EventKind::WrongChord) || is(EventKind::Note)) as usize;
                } else {
                    passed += is(EventKind::Chord) as usize;
                }
            }
        }
    }
    println!("{right} of {n} strums right, {told_wrong} told wrong; {passed} of {} near misses passed", n * 3);
    assert!(right * 100 >= n * 80 && told_wrong * 100 <= n * 5 && passed * 100 <= n * 3 * 5);
}

/// A chart's chord, which any way to play it will do for: here one shape, every three frets.
#[test]
fn strummed_any_way() {
    let (mut right, mut told_wrong, mut passed, mut n) = (0, 0, 0, 0);
    for seed in 1..=4 {
        for near in [0, -1, 1, 2] {
            let mut g = Guitar::new(48_000.0, seed);
            for (c, chord) in CHORDS.iter().enumerate() {
                let strings: Vec<usize> = (0..6).filter(|s| chord[*s] > 0).collect();
                let mut asked = *chord;
                asked[strings[(c + seed as usize) % strings.len()]] += near;
                let ways: Vec<Vec<u8>> = (-5..=5).map(|up| asked.iter().filter(|m| **m > 0).map(|m| (m + up * 3) as u8).collect()).collect();
                g.det.set_chords(&Chords::new(c as u32 + 1, ways.iter().map(|w| w.as_slice())));
                for &s in &strings {
                    g.pick(s, chord[s]);
                    g.wait(0.008);
                }
                g.wait(0.9);
                let heard: Vec<Event> = g.heard.drain(..).collect();
                let way = heard.iter().find(|e| e.kind == EventKind::Chord);
                if near == 0 {
                    n += 1;
                    right += way.is_some_and(|e| e.midi == 5.0 && e.freq_hz == c as f32 + 1.0) as usize;
                    told_wrong += heard.iter().any(|e| e.kind == EventKind::WrongChord) as usize;
                } else {
                    passed += way.is_some() as usize;
                }
            }
        }
    }
    println!("{right} of {n} strums right, {told_wrong} told wrong; {passed} of {} near misses passed", n * 3);
    assert!(right * 100 >= n * 70 && told_wrong * 100 <= n * 5 && passed * 100 <= n * 3 * 5);
}

/// The ways of one chord that differ only in their octaves, all asked at once: which was it?
/// (A string's fundamental can be weak, and then it looks like the note an octave up.)
#[test]
fn strummed_in_which_octave() {
    // F#m7b5, whose C and E in particular can be at either end.
    const WAYS: [[u8; 4]; 5] = [[54, 60, 64, 69], [54, 64, 69, 72], [60, 66, 69, 76], [64, 69, 72, 78], [66, 72, 76, 81]];
    let (mut right, mut other, mut n) = (0, 0, 0);
    for seed in 1..=40 {
        let mut g = Guitar::new(48_000.0, seed);
        g.det.set_chords(&Chords::new(1, WAYS.iter().map(|w| w.as_slice())));
        for (i, way) in WAYS.iter().enumerate() {
            for (s, &midi) in way.iter().enumerate() {
                g.pick(s, midi as i32);
                g.wait(0.008);
            }
            g.wait(0.6);
            n += 1;
            for e in g.heard.drain(..).filter(|e| e.kind == EventKind::Chord) {
                *(if e.midi == i as f32 { &mut right } else { &mut other }) += 1;
            }
        }
    }
    println!("{right} of {n} strums right, {other} in other octaves");
    assert!(right * 100 >= n * 80 && other * 100 <= n);
}

/// A strum has something near every harmonic of a low note, which another way to play the chord may have.
#[test]
fn strummed_not_one_low_note() {
    const WAYS: [[u8; 4]; 3] = [[42, 52, 57, 60], [45, 54, 60, 64], [54, 60, 64, 69]];
    let (mut right, mut notes, n) = (0, 0, 200);
    for seed in 1..=n {
        let mut g = Guitar::new(48_000.0, seed);
        g.det.set_chords(&Chords::new(1, WAYS.iter().map(|w| w.as_slice())));
        for (s, &midi) in WAYS[2].iter().enumerate() {
            g.pick(s, midi as i32);
            g.wait(0.012);
        }
        g.wait(0.4);
        for (kind, i) in g.take() {
            right += (kind == EventKind::Chord && i == 2) as u64;
            notes += (kind == EventKind::Note) as u64;
        }
    }
    println!("{right} of {n} strums right, {notes} heard as a note");
    assert!(right * 100 >= n * 95 && notes == 0);
}

#[test]
fn a_note_picked_twice() {
    let mut g = Guitar::new(48_000.0, 5);
    g.ask(&CHORDS[0]);
    g.pick(0, 43);
    g.wait(0.5);
    g.pick(0, 43);
    g.wait(0.5);
    assert_eq!(g.take(), [(EventKind::Note, 43), (EventKind::Note, 43)]);
}

/// Many more of them, as the browser tests play them: a miss now and then, never a wrong note.
#[test]
fn how_often_unheard() {
    let (mut played, mut heard, mut wrong) = (0, 0, 0);
    for seed in 10..40 {
        let mut g = Guitar::new(48_000.0, seed);
        for (c, chord) in CHORDS.iter().enumerate() {
            // Somewhere else on the neck each time.
            let up = (seed as i32 + 3 * c as i32) % 8;
            let chord = chord.map(|m| if m > 0 { m + up } else { 0 });
            g.ask(&chord);
            for (string, &midi) in chord.iter().enumerate().filter(|(_, m)| **m > 0) {
                g.pick(string, midi);
                g.wait(0.45);
                played += 1;
                for (kind, m) in g.take() {
                    match kind {
                        EventKind::Note if m == midi => heard += 1,
                        EventKind::Unpitched => {}
                        _ => wrong += 1,
                    }
                }
            }
        }
    }
    println!("{heard} of {played} heard, {wrong} wrong");
    assert!(heard * 1000 >= played * 975 && wrong * 1000 <= played * 5);
}

/// Picks are heard as soon as it is on.
#[test]
fn at_once() {
    let mut g = Guitar::new(48_000.0, 7);
    g.det = Detector::new(48_000.0, g.params);
    g.wait(0.03);
    g.pick(3, 60);
    g.wait(0.3);
    assert_eq!(g.take(), [(EventKind::Note, 60)]);
}

/// Switched off again, it is the detector the other drills use.
#[test]
fn off_again() {
    let mut g = Guitar::new(48_000.0, 6);
    g.pick(0, 45);
    g.wait(1.0);
    g.det.set_params(Params::default());
    g.synth.mute(0);
    g.wait(0.5);
    g.pick(1, 57);
    g.wait(0.5);
    assert_eq!(g.take(), [(EventKind::Note, 45), (EventKind::Note, 57)]);
}
