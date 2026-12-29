// Replay a WAV file through the detector and print every event.
//
//   cargo run -p nt-dsp --release --example replay_wav -- <file.wav> [key=value ...]
//
// key=value pairs override detection settings by their web-app name, e.g.
// `gateDb=-70 onsetDb=4`. `channel=1` picks the right channel of a stereo file
// (default: left). `quiet=1` prints only the note sequence and a summary.
use nt_dsp::wav::Wav;
use nt_dsp::{Detector, EventKind, Params};

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let path = args.first().expect("usage: replay_wav <file.wav> [key=value ...]");
    let wav = Wav::parse(&std::fs::read(path).expect("read wav")).expect("parse wav");
    let sr = wav.sample_rate;
    let mut keys = Params::default().to_array();
    let (mut channel, mut quiet) = (0usize, false);
    for kv in &args[1..] {
        let (k, v) = kv.split_once('=').expect("key=value");
        let v: f32 = v.parse().expect("number");
        match k {
            "channel" => channel = v as usize,
            "quiet" => quiet = v != 0.0,
            _ => {
                let idx = Params::KEYS.iter().position(|n| *n == k).unwrap_or_else(|| panic!("unknown key {k}"));
                keys[idx] = v;
            }
        }
    }
    let mut det = Detector::new(sr, Params::from_array(&keys));
    let mono = wav.channel(channel);
    let (mut unp, mut onsets, mut repeats) = (0, 0, 0);
    let mut seq = Vec::new();
    let mut lat = Vec::new();
    for block in mono.chunks(128) {
        det.process(block);
        for e in det.events() {
            let t = e.onset_frame as f32 / sr;
            match e.kind {
                EventKind::Note => {
                    seq.push(e.midi.round() as i32);
                    lat.push((e.emit_frame - e.onset_frame) as f32 * 1000.0 / sr);
                }
                EventKind::Unpitched => unp += 1,
                EventKind::Onset => onsets += 1,
                EventKind::Repeat => repeats += 1,
                EventKind::Pitch => continue,
                EventKind::Chord | EventKind::WrongChord => {}
            }
            if !quiet {
                println!(
                    "{t:8.3}s {:<9} midi={:6.2} clar={:.2} lvl={:6.1}dB lat={:5.1}ms",
                    format!("{:?}", e.kind),
                    e.midi,
                    e.clarity,
                    e.level_db,
                    (e.emit_frame - e.onset_frame) as f32 * 1000.0 / sr
                );
            }
        }
    }
    lat.sort_by(|a, b| a.partial_cmp(b).unwrap());
    let med = lat.get(lat.len() / 2).copied().unwrap_or(0.0);
    let max = lat.last().copied().unwrap_or(0.0);
    println!("sequence: {seq:?}");
    println!(
        "notes={} unpitched={unp} repeats={repeats} onsets={onsets} latency median={med:.1}ms max={max:.1}ms",
        seq.len()
    );
}
