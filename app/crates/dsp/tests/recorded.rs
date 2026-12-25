//! Detector tests on real guitar recordings in `example_audio/` at the repository
//! root. Skipped (with a message) when the file is not there.

use nt_dsp::wav::Wav;
use nt_dsp::{Detector, EventKind, Params};

fn load(name: &str) -> Option<Wav> {
    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../example_audio").join(name);
    match std::fs::read(&path) {
        Ok(b) => Some(Wav::parse(&b).expect("parse wav")),
        Err(_) => {
            eprintln!("skipping: {} not found", path.display());
            None
        }
    }
}

fn notes(wav: &Wav, params: Params) -> Vec<i32> {
    let mut det = Detector::new(wav.sample_rate, params);
    let mut out = Vec::new();
    for block in wav.channel(0).chunks(128) {
        det.process(block);
        out.extend(det.events().iter().filter(|e| e.kind == EventKind::Note).map(|e| e.midi.round() as i32));
    }
    out
}

/// True if `want` appears in order inside `got`; returns how many extra notes there were.
fn subsequence_extras(want: &[i32], got: &[i32]) -> Option<usize> {
    let mut i = 0;
    for &g in got {
        if i < want.len() && g == want[i] {
            i += 1;
        }
    }
    (i == want.len()).then(|| got.len() - want.len())
}

/// A hot (clipping) DI recording: an F# major scale over two octaves, played twice,
/// one pick per note, with pick scrape before most attacks and fret noise between.
/// It used to give 38 notes for 30 picks (repeats from pick scrape and from the level
/// follower rippling on low strings).
#[test]
fn f_sharp_major_two_octaves_twice() {
    let Some(wav) = load("example-30-notes.wav") else { return };
    let run: Vec<i32> = vec![42, 44, 46, 47, 49, 51, 53, 54, 56, 58, 59, 61, 63, 65, 66];
    let want: Vec<i32> = run.iter().chain(run.iter()).copied().collect();
    for gate in [-70.0, -50.0, -30.0] {
        let mut p = Params::default();
        p.gate_db = gate;
        let got = notes(&wav, p);
        println!("gate {gate}: {got:?}");
        let extras = subsequence_extras(&want, &got)
            .unwrap_or_else(|| panic!("gate {gate}: the 30 picked notes were not all found in order: {got:?}"));
        // One squeak while shifting position between the two runs is a real pitched
        // sound at -28 dBFS; anything more is a double count.
        assert!(extras <= 1, "gate {gate}: {extras} extra notes: {got:?}");
    }
}

/// Fret hand sliding up and down the neck with nothing picked (DI, same rig as above).
/// Squeaks off the wound strings are loud (up to -7 dBFS) and briefly pitched, so the
/// gate can't remove them; the default pitch strictness has to. It gave 46 notes at
/// the old default (yinThreshold 0.15). The few that remain are clean low pitches,
/// most likely a wound string dragged into ringing: real sound, not a misreading.
#[test]
fn string_noise_from_sliding_hand() {
    let Some(wav) = load("example-string-noise.wav") else { return };
    let got = notes(&wav, Params::default());
    println!("{got:?}");
    assert!(got.len() <= 5, "{} false notes from string noise: {got:?}", got.len());
}

/// A2 then B2, one pick each (DI, 44.1 kHz). Live, the same performance showed a second A2
/// 0.17 s after the first (example-double-pick.png). That pick is not in this file: at
/// 0.249 s the screenshot has a 13.5 dB pick signal for one 5 ms point, the file 2.6 dB,
/// and the level of the two agrees throughout. So the click came from the live audio path:
/// lost samples (see below). The file reads right as it is; it doubles once damaged.
#[test]
fn lost_samples_do_not_double_a_note() {
    let Some(wav) = load("example-double-pick.wav") else { return };
    assert_eq!(notes(&wav, Params::default()), [45, 47], "undamaged");

    let clean = wav.channel(0);
    let sr = wav.sample_rate;
    let (mut runs, mut set_off, mut wrong) = (0, 0, Vec::new());
    // From after the same-note window up to just before the B2.
    for step in 0..42 {
        let at = ((0.21 + step as f32 * 0.01) * sr) as usize;
        for (silence, lost) in [(0, 128), (0, 256), (128, 0), (480, 0), (64, 64), (480, 480)] {
            let mut samples = clean[..at].to_vec();
            samples.resize(at + silence, 0.0);
            samples.extend_from_slice(&clean[at + lost..]);
            let mut det = Detector::new(sr, Params::default());
            let (mut got, mut onset) = (Vec::new(), false);
            for block in samples.chunks(128) {
                det.process(block);
                for e in det.events() {
                    match e.kind {
                        EventKind::Note => got.push(e.midi.round() as i32),
                        EventKind::Onset => onset |= (at..at + 1300).contains(&(e.onset_frame as usize)),
                        _ => {}
                    }
                }
            }
            runs += 1;
            set_off += onset as usize;
            if got != [45, 47] {
                wrong.push((at as f32 / sr, silence, lost, got));
            }
        }
    }
    println!("{runs} damaged copies, pick detector set off in {set_off}, wrong notes in {}: {wrong:?}", wrong.len());
    assert!(set_off * 3 > runs, "the damage should set off the pick detector often: {set_off}/{runs}");
    // It was 131 of 252 before same-note picks had to raise the level.
    assert!(wrong.len() * 50 <= runs, "wrong notes in {}/{runs}: {wrong:?}", wrong.len());
}

/// What the browser received (`?capture`), 48 kHz from a 44.1 kHz interface. Chrome's audio
/// thread fell behind and dropped one 128-sample input buffer (2.9 ms) at each click.
/// - example-lost-samples-double.wav: A2 with a click 0.70 s in, then B2. It used to read A2, A2, B2.
/// - example-lost-samples.wav, .webp: B2 with clicks 0.36 and 0.47 s in, then A2.
#[test]
fn captured_lost_samples() {
    for (name, want) in [("example-lost-samples-double.wav", vec![45, 47]), ("example-lost-samples.wav", vec![47, 45])] {
        let Some(wav) = load(name) else { continue };
        assert_eq!(notes(&wav, Params::default()), want, "{name}");
    }
}
