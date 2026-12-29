// Score the detector on recorded chords (npm run record): what the Chords drill would
// have made of them, where notes count in any order, once each.
//
//   cargo run -p nt-dsp --release --example score_chords -- [folder ...] [key=value ...]
//
// Without a folder: every one in chord-recordings/. key=value pairs override detection
// settings by their web-app name (ringing=0: as the other drills listen). `list=1` prints
// every chord. `near=1` also asks for chords that are nearly the ones strummed, which
// must not pass.
//
// What was played isn't always what was asked. A played.json in the folder says what was:
// {"picks": [[frame, midi], ...]} or {"strums": [{"at": frame, "notes": [midi, ...]}, ...]}.
use nt_dsp::wav::Wav;
use nt_dsp::{Detector, EventKind, Params};
use serde_json::Value;
use std::path::{Path, PathBuf};

#[derive(Default, Clone)]
struct Tally {
    chords: usize,
    /// Every note heard and nothing else.
    clean: usize,
    /// Strums heard as the chord, heard as a wrong one, and passed over.
    strummed: usize,
    wrong_chord: usize,
    unsure: usize,
    asked: usize,
    heard: usize,
    /// Notes not in the chord, and notes heard again though not picked again.
    wrong: usize,
    again: usize,
    latency_ms: Vec<f32>,
}

impl Tally {
    fn add(&mut self, o: &Tally) {
        self.chords += o.chords;
        self.clean += o.clean;
        self.strummed += o.strummed;
        self.wrong_chord += o.wrong_chord;
        self.unsure += o.unsure;
        self.asked += o.asked;
        self.heard += o.heard;
        self.wrong += o.wrong;
        self.again += o.again;
        self.latency_ms.extend(&o.latency_ms);
    }

    fn print(&self, name: &str) {
        let mut l = self.latency_ms.clone();
        l.sort_by(f32::total_cmp);
        let at = |q: f32| l.get(((l.len() as f32 - 1.0) * q) as usize).copied().unwrap_or(0.0);
        println!(
            "{name}: {} chords, {} clean | {} of {} notes heard, {} wrong, {} again | strums: {} right, {} wrong, {} unsure | delay median {:.0} ms, 90% under {:.0} ms",
            self.chords,
            self.clean,
            self.heard,
            self.asked,
            self.wrong,
            self.again,
            self.strummed,
            self.wrong_chord,
            self.unsure,
            at(0.5),
            at(0.9)
        );
    }
}

struct Heard {
    kind: EventKind,
    frame: u64,
    midi: i32,
    delay_ms: f32,
}

struct Take {
    from: u64,
    to: u64,
    name: String,
    /// Each note as often as it was picked.
    notes: Vec<i32>,
}

/// Listen to the whole recording, asking for each take's chord (as `ask` changes it) from its start.
fn detect(wav: &Wav, params: Params, takes: &[Take], ask: impl Fn(&[i32]) -> Vec<i32>) -> Vec<Heard> {
    let mut det = Detector::new(wav.sample_rate, params);
    let mut out = Vec::new();
    let mut next = 0;
    for (b, block) in wav.samples.chunks(128).enumerate() {
        if next < takes.len() && (b * 128) as u64 >= takes[next].from {
            let mut p = params.to_array();
            let at = Params::COUNT - 6;
            p[at..].fill(0.0);
            for (i, m) in ask(&takes[next].notes).into_iter().take(6).enumerate() {
                p[at + i] = m as f32;
            }
            det.set_params(Params::from_array(&p));
            next += 1;
        }
        det.process(block);
        out.extend(det.events().iter().filter(|e| e.kind != EventKind::Onset).map(|e| Heard {
            kind: e.kind,
            frame: e.onset_frame,
            midi: e.midi.round() as i32,
            delay_ms: (e.emit_frame - e.onset_frame) as f32 * 1000.0 / wav.sample_rate,
        }));
    }
    out
}

fn chord(notes: &[i32]) -> Vec<i32> {
    let mut c = notes.to_vec();
    c.sort();
    c.dedup();
    c
}

fn read_json(path: PathBuf) -> Option<Value> {
    Some(serde_json::from_slice(&std::fs::read(path).ok()?).expect("parse json"))
}

fn takes(folder: &Path) -> Vec<Take> {
    let session = read_json(folder.join("session.json")).expect("read session.json");
    let played = read_json(folder.join("played.json"));
    let int = |v: &Value| v.as_i64().expect("a number") as i32;
    let list = |v: &Value| v.as_array().expect("a list").clone();
    list(&session["takes"])
        .iter()
        .map(|t| {
            let (from, to) = (t["from"].as_u64().expect("from"), t["to"].as_u64().expect("to"));
            let inside = |v: &Value| (from..to).contains(&v.as_u64().expect("frame"));
            let notes = match &played {
                Some(p) if p["picks"].is_array() => list(&p["picks"]).iter().filter(|p| inside(&p[0])).map(|p| int(&p[1])).collect(),
                Some(p) => list(&p["strums"]).iter().find(|s| inside(&s["at"])).map(|s| list(&s["notes"]).iter().map(int).collect()).unwrap_or_default(),
                None => list(&t["notes"]).iter().map(|n| int(&n["midi"])).collect(),
            };
            Take { from, to, name: t["name"].as_str().unwrap_or("").into(), notes }
        })
        .collect()
}

fn score(folder: &Path, params: Params, list: bool, near: bool) -> Tally {
    let wav = Wav::parse(&std::fs::read(folder.join("audio.wav")).expect("read audio.wav")).expect("parse audio.wav");
    let takes = takes(folder);
    println!("{} ({:.0} s)", folder.display(), wav.samples.len() as f32 / wav.sample_rate);
    let started = std::time::Instant::now();
    let heard = detect(&wav, params, &takes, chord);
    println!("  {:.0} times as fast as it was played", wav.samples.len() as f32 / wav.sample_rate / started.elapsed().as_secs_f32());
    let mut all = Tally::default();
    for take in &takes {
        let mut t = Tally { chords: 1, asked: take.notes.len(), ..Tally::default() };
        let mut left = take.notes.clone();
        let mut got = Vec::new();
        for h in heard.iter().filter(|h| h.frame >= take.from && h.frame < take.to) {
            match h.kind {
                EventKind::Note => {
                    let mut mark = "";
                    if let Some(i) = left.iter().position(|&m| m == h.midi) {
                        left.remove(i);
                        t.heard += 1;
                        t.latency_ms.push(h.delay_ms);
                    } else if take.notes.contains(&h.midi) {
                        t.again += 1;
                        mark = "=";
                    } else {
                        t.wrong += 1;
                        mark = "!";
                    }
                    got.push(format!("{}{mark}", h.midi));
                }
                EventKind::Chord => {
                    t.strummed += 1;
                    t.heard += left.len();
                    t.latency_ms.push(h.delay_ms);
                    left.clear();
                    got.push("chord".into());
                }
                EventKind::WrongChord => {
                    t.wrong_chord += 1;
                    got.push(format!("chord with {}!", h.midi));
                }
                EventKind::Unpitched => {
                    t.unsure += 1;
                    got.push("?".into());
                }
                _ => {}
            }
        }
        t.clean = (left.is_empty() && t.wrong + t.again + t.wrong_chord == 0) as usize;
        if list {
            println!(
                "  {:7.1}s {:<12} {:?}, heard [{}]{}",
                take.from as f32 / wav.sample_rate,
                take.name,
                take.notes,
                got.join(", "),
                if left.is_empty() { String::new() } else { format!(", missed {left:?}") }
            );
        }
        all.add(&t);
    }
    if near {
        // Each note in turn, or all of them, one or two semitones off.
        let mut kinds: Vec<(Option<usize>, i32)> = Vec::new();
        for shift in [-2, -1, 1, 2] {
            kinds.extend((0..6).map(|i| (Some(i), shift)));
            kinds.push((None, shift));
        }
        let results: Vec<[usize; 4]> = std::thread::scope(|s| {
            let runs: Vec<_> = kinds
                .iter()
                .map(|&(which, shift)| {
                    let (wav, takes) = (&wav, &takes);
                    s.spawn(move || {
                        let ask = |notes: &[i32]| {
                            let mut c = chord(notes);
                            c.iter_mut().enumerate().for_each(|(i, m)| *m += if which.is_none_or(|w| w == i) { shift } else { 0 });
                            chord(&c)
                        };
                        let heard = detect(wav, params, takes, ask);
                        let mut n = [0; 4];
                        for t in takes.iter().filter(|t| which.is_none_or(|w| w < chord(&t.notes).len()) && ask(&t.notes).len() == chord(&t.notes).len()) {
                            n[0] += 1;
                            let mut mine = heard.iter().filter(|h| h.frame >= t.from && h.frame < t.to).map(|h| h.kind);
                            match mine.find(|k| matches!(k, EventKind::Chord | EventKind::WrongChord)) {
                                Some(EventKind::Chord) => n[1] += 1,
                                Some(_) => n[2] += 1,
                                None => n[3] += 1,
                            }
                        }
                        n
                    })
                })
                .collect();
            runs.into_iter().map(|r| r.join().unwrap()).collect()
        });
        for (name, whole) in [("one note", false), ("whole shape", true)] {
            let mut n = [0; 4];
            for (_, r) in kinds.iter().zip(&results).filter(|((w, _), _)| w.is_none() == whole) {
                (0..4).for_each(|i| n[i] += r[i]);
            }
            println!("  asked for {name} off: {} | passed {}, told wrong {}, unsure {}", n[0], n[1], n[2], n[3]);
        }
    }
    all.print("  heard");
    all
}

fn main() {
    let mut keys = Params { ringing: 1.0, ..Params::default() }.to_array();
    let mut folders: Vec<PathBuf> = Vec::new();
    let (mut list, mut near) = (false, false);
    for arg in std::env::args().skip(1) {
        match arg.split_once('=') {
            Some(("list", v)) => list = v != "0",
            Some(("near", v)) => near = v != "0",
            Some((k, v)) => {
                let i = Params::KEYS.iter().position(|n| *n == k).unwrap_or_else(|| panic!("unknown key {k}"));
                keys[i] = v.parse().expect("number");
            }
            None => folders.push(arg.into()),
        }
    }
    if folders.is_empty() {
        let all = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../chord-recordings");
        folders = std::fs::read_dir(&all).map(|d| d.flatten().map(|e| e.path()).collect()).unwrap_or_default();
        folders.retain(|f| f.join("session.json").exists());
        folders.sort();
    }
    let mut all = Tally::default();
    for f in &folders {
        all.add(&score(f, Params::from_array(&keys), list, near));
    }
    if folders.len() > 1 {
        all.print("all");
    }
}
