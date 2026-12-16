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
