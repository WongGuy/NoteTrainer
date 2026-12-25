//! End-to-end detector tests on synthesized plucked strings.
//!
//! Run with `cargo test -p nt-dsp -- --nocapture` to see the latency report.

use nt_dsp::synth::GuitarSynth;
use nt_dsp::{midi_to_hz, Detector, Event, EventKind, Params};

/// Standard tuning, low to high: E2 A2 D3 G3 B3 E4.
const OPEN: [i32; 6] = [40, 45, 50, 55, 59, 64];
/// Bass, low to high: E1 A1 D2 G2.
const BASS_OPEN: [i32; 4] = [28, 33, 38, 43];

/// The web app's bass defaults (INSTRUMENTS.bass.params in shared/instruments.ts).
fn bass() -> Params {
    Params { min_freq_hz: 35.0, max_freq_hz: 500.0, ..Params::default() }
}
const BLOCK: usize = 128;

#[derive(Clone, Copy)]
struct Pluck {
    frame: u64,
    midi: i32,
    voice: usize,
    amp: f32,
    /// Bitmask of voices to mute at this moment (a lifted fretting finger).
    mutes: u8,
}

/// Settings for playing with other strings left ringing. The default pitch strictness
/// is tuned to ignore fret-hand noise and drops many notes picked over ringing strings
/// (it can even report the ringing string instead), so these cases test the detector at
/// the strictness Settings recommends for that style of playing.
fn ringing_tolerant() -> Params {
    Params { yin_threshold: nt_dsp::params::RINGING_TOLERANT_YIN_THRESHOLD, ..Params::default() }
}

fn pl(frame: u64, midi: i32, voice: usize, amp: f32) -> Pluck {
    Pluck { frame, midi, voice, amp, mutes: 0 }
}

fn run(sr: f32, plucks: &[Pluck], seconds: f32, params: Params, noise_db: f32) -> Vec<Event> {
    let mut synth = GuitarSynth::new(sr, 6, 7);
    synth.noise_amp = 10f32.powf(noise_db / 20.0);
    let mut det = Detector::new(sr, params);
    let total = (seconds * sr) as u64;
    let mut buf = vec![0.0f32; BLOCK];
    let mut next = 0;
    let mut frame = 0u64;
    let mut events = Vec::new();
    while frame < total {
        for (i, s) in buf.iter_mut().enumerate() {
            while next < plucks.len() && plucks[next].frame <= frame + i as u64 {
                let p = plucks[next];
                for v in 0..6 {
                    if p.mutes & (1 << v) != 0 {
                        synth.mute(v);
                    }
                }
                synth.pluck(p.voice, midi_to_hz(p.midi as f32, 440.0), p.amp);
                next += 1;
            }
            *s = synth.next();
        }
        det.process(&buf);
        events.extend_from_slice(det.events());
        frame += BLOCK as u64;
    }
    events
}

fn notes(events: &[Event]) -> Vec<Event> {
    events.iter().copied().filter(|e| e.kind == EventKind::Note).collect()
}

struct Report {
    /// Right note name (pitch class), any octave.
    ok: usize,
    /// Right note name and octave.
    exact: usize,
    extra: usize,
    total: usize,
    latencies_ms: Vec<f32>,
}

/// Match each pluck to the first note whose onset lies between 10 ms before it and
/// the next pluck. Notes matched to no pluck are "extra": in the trainer they would
/// count as wrong notes.
fn score(sr: f32, plucks: &[Pluck], events: &[Event], label: &str) -> Report {
    let ns = notes(events);
    let early = (0.010 * sr) as i64;
    let mut used = vec![false; ns.len()];
    let mut ok = 0;
    let mut exact = 0;
    let mut lat = Vec::new();
    let mut failures = Vec::new();
    for (i, p) in plucks.iter().enumerate() {
        let lo = p.frame as i64 - early;
        let hi = plucks.get(i + 1).map_or(i64::MAX, |q| q.frame as i64 - early);
        let hit = ns
            .iter()
            .enumerate()
            .find(|(k, e)| !used[*k] && (e.onset_frame as i64) >= lo && (e.onset_frame as i64) < hi);
        match hit {
            Some((k, e)) => {
                used[k] = true;
                if (e.midi.round() as i32 - p.midi).rem_euclid(12) == 0 {
                    let cents = (e.midi - e.midi.round()) * 100.0;
                    assert!(cents.abs() < 25.0, "{label}: midi {} read {:.2}", p.midi, e.midi);
                    ok += 1;
                    if e.midi.round() as i32 == p.midi {
                        exact += 1;
                    } else {
                        failures.push(format!("midi {} read as {:.2} (octave off)", p.midi, e.midi));
                    }
                    lat.push((e.emit_frame - p.frame) as f32 * 1000.0 / sr);
                } else {
                    failures.push(format!("midi {} read as {:.2}", p.midi, e.midi));
                }
            }
            None => {
                let near = |k: EventKind| {
                    events.iter().any(|e| e.kind == k && (e.onset_frame as i64) >= lo && (e.onset_frame as i64) < hi)
                };
                let why = if !near(EventKind::Onset) {
                    "no pick detected"
                } else if near(EventKind::Unpitched) {
                    "pick found, pitch unclear"
                } else {
                    "pick found, no result"
                };
                failures.push(format!("midi {} at frame {}: {why}", p.midi, p.frame));
            }
        }
    }
    let extra = used.iter().filter(|u| !**u).count();
    lat.sort_by(|a, b| a.partial_cmp(b).unwrap());
    let med = if lat.is_empty() { 0.0 } else { lat[lat.len() / 2] };
    let max = lat.last().copied().unwrap_or(0.0);
    println!(
        "[{label}] note name {ok}/{n}, exact octave {exact}/{n}, {extra} extra notes, detect latency median {med:.1} ms, max {max:.1} ms",
        n = plucks.len()
    );
    for f in failures.iter().take(6) {
        println!("    {f}");
    }
    Report { ok, exact, extra, total: plucks.len(), latencies_ms: lat }
}

fn every_fret(sr: f32, frets: i32, gap_s: f32, amp: f32) -> Vec<Pluck> {
    every_fret_on(&OPEN, sr, frets, gap_s, amp)
}

fn every_fret_on(open_strings: &[i32], sr: f32, frets: i32, gap_s: f32, amp: f32) -> Vec<Pluck> {
    let mut v = Vec::new();
    let mut t = 0.2f32;
    for (s, &open) in open_strings.iter().enumerate() {
        for f in 0..=frets {
            let mut p = pl((t * sr) as u64, open + f, s, amp);
            if f == 0 && s > 0 {
                p.mutes = 1 << (s - 1);
            }
            v.push(p);
            t += gap_s;
        }
    }
    v
}

#[test]
fn every_fret_48k() {
    let sr = 48000.0;
    let plucks = every_fret(sr, 17, 0.35, 0.3);
    let secs = plucks.last().unwrap().frame as f32 / sr + 0.5;
    let ev = run(sr, &plucks, secs, Params::default(), -75.0);
    let r = score(sr, &plucks, &ev, "every fret 0-17 @48k");
    assert_eq!(r.exact, r.total);
    assert!(*r.latencies_ms.last().unwrap() < 45.0, "slowest detection too slow");
}

#[test]
fn every_fret_with_octave_check() {
    let sr = 48000.0;
    let plucks = every_fret(sr, 17, 0.35, 0.3);
    let secs = plucks.last().unwrap().frame as f32 / sr + 0.5;
    let mut p = Params::default();
    p.subharmonic_check = 1.0;
    let ev = run(sr, &plucks, secs, p, -75.0);
    let r = score(sr, &plucks, &ev, "every fret 0-17 @48k, octave check on");
    assert_eq!(r.exact, r.total);
}

#[test]
fn every_fret_44k1_and_96k() {
    for sr in [44100.0, 96000.0] {
        let plucks = every_fret(sr, 12, 0.35, 0.3);
        let secs = plucks.last().unwrap().frame as f32 / sr + 0.5;
        let ev = run(sr, &plucks, secs, Params::default(), -75.0);
        let r = score(sr, &plucks, &ev, &format!("every fret 0-12 @{}", sr));
        assert_eq!(r.exact, r.total);
    }
}

#[test]
fn soft_picks_are_found() {
    let sr = 48000.0;
    // -30 dBFS peaks, well above the -50 dBFS default gate.
    let plucks = every_fret(sr, 5, 0.35, 0.03);
    let secs = plucks.last().unwrap().frame as f32 / sr + 0.5;
    let ev = run(sr, &plucks, secs, Params::default(), -80.0);
    let r = score(sr, &plucks, &ev, "soft picks");
    assert_eq!(r.exact, r.total);
}

#[test]
fn bass_every_fret() {
    for sr in [44100.0, 48000.0] {
        let plucks = every_fret_on(&BASS_OPEN, sr, 20, 0.4, 0.3);
        let secs = plucks.last().unwrap().frame as f32 / sr + 0.5;
        let ev = run(sr, &plucks, secs, bass(), -75.0);
        let r = score(sr, &plucks, &ev, &format!("bass every fret 0-20 @{sr}"));
        assert_eq!(r.exact, r.total);
        assert_eq!(r.extra, 0);
        // About two periods of low E (24 ms each), plus confirmations.
        assert!(*r.latencies_ms.last().unwrap() < 80.0, "slowest bass detection too slow");
    }
}

#[test]
fn bass_soft_picks_and_octave_check() {
    let sr = 48000.0;
    let plucks = every_fret_on(&BASS_OPEN, sr, 7, 0.4, 0.03);
    let secs = plucks.last().unwrap().frame as f32 / sr + 0.5;
    let ev = run(sr, &plucks, secs, bass(), -80.0);
    let r = score(sr, &plucks, &ev, "bass soft picks");
    assert_eq!(r.exact, r.total);

    let plucks = every_fret_on(&BASS_OPEN, sr, 12, 0.4, 0.3);
    let secs = plucks.last().unwrap().frame as f32 / sr + 0.5;
    let ev = run(sr, &plucks, secs, Params { subharmonic_check: 1.0, ..bass() }, -75.0);
    let r = score(sr, &plucks, &ev, "bass every fret 0-12, octave check on");
    assert_eq!(r.exact, r.total);
}

/// Quick single notes on bass, each string muted as the next is picked (a bassist's
/// usual technique), down to eighth notes at 150 bpm.
#[test]
fn bass_fast_lines() {
    let sr = 48000.0;
    for (gap, min_ok, max_extra) in [(0.3f32, 1.0f32, 0usize), (0.2, 0.97, 1)] {
        let mut rng = nt_dsp::synth::Rng::new(9);
        let mut plucks = Vec::new();
        let mut t = 0.2f32;
        let mut last: Option<usize> = None;
        for _ in 0..60 {
            let s = ((rng.next_f32() * 0.5 + 0.5) * 4.0) as usize % 4;
            let fret = ((rng.next_f32() * 0.5 + 0.5) * 13.0) as i32;
            let mut p = pl((t * sr) as u64, BASS_OPEN[s] + fret, s, 0.3);
            if let Some(ls) = last {
                p.mutes = 1 << ls;
            }
            plucks.push(p);
            last = Some(s);
            t += gap;
        }
        let ev = run(sr, &plucks, t + 0.5, bass(), -75.0);
        let r = score(sr, &plucks, &ev, &format!("bass line {:.0} ms apart", gap * 1000.0));
        assert!(r.exact as f32 >= min_ok * r.total as f32, "too many misses: {}/{}", r.exact, r.total);
        assert!(r.extra <= max_extra, "too many extra notes: {}", r.extra);
    }
}

/// The bass range leaves guitar notes alone: the same guitar run, bass settings.
#[test]
fn guitar_notes_with_bass_range() {
    let sr = 48000.0;
    let plucks: Vec<Pluck> = every_fret(sr, 12, 0.35, 0.3).into_iter().filter(|p| p.midi <= 71).collect();
    let secs = plucks.last().unwrap().frame as f32 / sr + 0.5;
    let ev = run(sr, &plucks, secs, bass(), -75.0);
    let r = score(sr, &plucks, &ev, "guitar notes up to B4 with bass settings");
    assert_eq!(r.exact, r.total);
}

fn passage(sr: f32, gap_s: f32, mute_fretted: bool) -> (Vec<Pluck>, f32) {
    let mut rng = nt_dsp::synth::Rng::new(42);
    let mut plucks = Vec::new();
    let mut t = 0.2f32;
    let mut last: Option<(usize, i32)> = None;
    for _ in 0..80 {
        // Never pick the same string twice in a row.
        let mut s = ((rng.next_f32() * 0.5 + 0.5) * 6.0) as usize % 6;
        if last.map(|l| l.0) == Some(s) {
            s = (s + 1) % 6;
        }
        let fret = ((rng.next_f32() * 0.5 + 0.5) * 13.0) as i32;
        let mut p = pl((t * sr) as u64, OPEN[s] + fret, s, 0.25);
        if let (true, Some((ls, lf))) = (mute_fretted, last) {
            if lf > 0 {
                p.mutes = 1 << ls; // lifting the finger mutes a fretted note; open strings ring on
            }
        }
        plucks.push(p);
        last = Some((s, fret));
        t += gap_s;
    }
    (plucks, t + 0.5)
}

#[test]
fn fast_passage_like_real_playing() {
    let sr = 48000.0;
    // (gap between notes, minimum share found, most extra notes allowed)
    for (gap, min_ok, max_extra) in [(0.25f32, 0.95f32, 2usize), (0.11, 0.87, 3)] {
        let (plucks, secs) = passage(sr, gap, true);
        let ev = run(sr, &plucks, secs, ringing_tolerant(), -75.0);
        let r = score(sr, &plucks, &ev, &format!("passage {:.0} ms apart, fretted notes muted on release", gap * 1000.0));
        assert!(r.ok as f32 >= min_ok * r.total as f32, "too many misses: {}/{}", r.ok, r.total);
        assert!(r.extra <= max_extra, "too many extra notes: {}", r.extra);
    }
}

/// Worst case: every string keeps ringing at full sustain. Reported, loosely checked.
#[test]
fn stress_all_strings_ringing() {
    let sr = 48000.0;
    for gap in [0.5f32, 0.25] {
        let (plucks, secs) = passage(sr, gap, false);
        let ev = run(sr, &plucks, secs, ringing_tolerant(), -75.0);
        let r = score(sr, &plucks, &ev, &format!("STRESS all strings ringing, {:.0} ms apart", gap * 1000.0));
        assert!(r.ok as f32 >= 0.75 * r.total as f32, "stress case collapsed: {}/{}", r.ok, r.total);
        assert!(r.extra * 8 <= r.total, "stress case: too many extra notes: {}", r.extra);
    }
}

/// Re-picking a note that still rings barely raises the level, so the default `onset_db`
/// (7, high enough to ignore a touch on a ringing string) misses a few of these.
#[test]
fn repicking_a_ringing_note() {
    let sr = 48000.0;
    let mut plucks = Vec::new();
    for (i, midi) in [45, 52, 57, 64].iter().enumerate() {
        for k in 0..6 {
            let t = 0.2 + i as f32 * 1.6 + k as f32 * 0.22;
            plucks.push(pl((t * sr) as u64, *midi, i, 0.25));
        }
    }
    let secs = plucks.last().unwrap().frame as f32 / sr + 0.5;
    let ev = run(sr, &plucks, secs, ringing_tolerant(), -75.0);
    let r = score(sr, &plucks, &ev, "re-picking the same note every 220 ms");
    assert!(r.exact as f32 >= 0.87 * r.total as f32, "too many misses: {}/{}", r.exact, r.total);
    assert_eq!(r.extra, 0);
}

/// One string through a dark pickup (little above 500 Hz, so a click stands out in the top
/// bands as it does on a real DI), with clicks and re-picks added. Times in seconds; click
/// levels are relative to the pluck. Returns the events after the first pluck at 0.2 s.
fn dark_string(midi: i32, clicks: &[(f32, f32)], repick: Option<(f32, f32)>) -> Vec<Event> {
    let sr = 48000.0;
    let amp = 0.05;
    let at = |t: f32| (t * sr) as usize;
    let mut synth = GuitarSynth::new(sr, 1, 5);
    let mut rng = nt_dsp::synth::Rng::new(21);
    let mut det = Detector::new(sr, Params::default());
    let k = 1.0 - (-2.0 * std::f32::consts::PI * 500.0 / sr).exp();
    let (mut lp1, mut lp2, mut prev) = (0.0f32, 0.0f32, 0.0f32);
    let mut events = Vec::new();
    for i in 0..at(1.0) {
        if i == at(0.2) {
            synth.pluck(0, midi_to_hz(midi as f32, 440.0), amp);
        }
        if let Some((t, level)) = repick {
            if i == at(t) {
                synth.pluck(0, midi_to_hz(midi as f32, 440.0), amp * level);
            }
        }
        lp1 += k * (synth.next() - lp1);
        lp2 += k * (lp1 - lp2);
        let mut x = lp2;
        // High-passed noise, dying away over 4 ms.
        let r = rng.next_f32();
        for &(t, level) in clicks {
            if i >= at(t) {
                x += (r - prev) * amp * level * (-((i - at(t)) as f32) / (0.004 * sr)).exp();
            }
        }
        prev = r;
        det.process(&[x]);
        events.extend_from_slice(det.events());
    }
    events
}

/// Noise over a ringing note sets off a top band, though the level barely moves: it reads
/// the note already sounding, long after `repeat_ms`, and used to count as a second pick.
#[test]
fn noise_over_a_ringing_note_is_not_a_second_pick() {
    for midi in [40, 45, 50, 55, 59] {
        for t in [0.5f32, 0.7] {
            let ev = dark_string(midi, &[(t, 0.2)], None);
            let onsets = ev.iter().filter(|e| e.kind == EventKind::Onset && e.onset_frame as f32 > (t - 0.001) * 48000.0);
            assert!(onsets.count() > 0, "midi {midi}: the noise at {t} s should set off the pick detector");
            let ns = notes(&ev);
            assert_eq!(ns.len(), 1, "midi {midi}, noise at {t} s: {ns:?}");
            assert!(ev.iter().any(|e| e.kind == EventKind::Repeat), "midi {midi}, noise at {t} s: not reported as a repeat");
        }
    }
}

/// The pick scraping the string sets off the detector up to 45 ms before the real attack,
/// while the old note still rings: the re-picked note must still count, once.
#[test]
fn scrape_before_repicking_a_ringing_note_still_counts() {
    for midi in [40, 45, 50, 55, 59] {
        for lead in [0.02f32, 0.03, 0.035, 0.045] {
            let ev = dark_string(midi, &[(0.6 - lead, 0.2)], Some((0.6, 1.0)));
            let ns = notes(&ev);
            assert_eq!(ns.len(), 2, "midi {midi}, scrape {lead} s before: {ns:?}");
        }
    }
}

#[test]
fn noise_alone_makes_no_notes() {
    let sr = 48000.0;
    for noise_db in [-70.0, -55.0, -40.0] {
        let ev = run(sr, &[], 3.0, Params::default(), noise_db);
        assert!(notes(&ev).is_empty(), "noise at {noise_db} dBFS produced notes: {:?}", notes(&ev));
    }
}

#[test]
fn tuner_mode_tracks_pitch() {
    let sr = 48000.0;
    let mut p = Params::default();
    p.tuner_mode = 1.0;
    let plucks = [pl(4800, 45, 1, 0.3)];
    let ev = run(sr, &plucks, 1.0, p, -75.0);
    let readings: Vec<f32> = ev
        .iter()
        .filter(|e| e.kind == EventKind::Pitch && e.freq_hz > 0.0 && e.emit_frame > 9600)
        .map(|e| e.midi)
        .collect();
    assert!(readings.len() > 50, "expected steady tuner readings, got {}", readings.len());
    for m in readings {
        assert!((m - 45.0).abs() < 0.1, "tuner read {m}");
    }
}

#[test]
fn a4_setting_shifts_note_numbers() {
    let sr = 48000.0;
    let mut p = Params::default();
    p.a4_hz = 432.0;
    // A note tuned to A4=432 should read as a whole semitone number under A4=432.
    let mut synth = GuitarSynth::new(sr, 1, 3);
    let mut det = Detector::new(sr, p);
    let mut buf = vec![0.0f32; BLOCK];
    let mut got = None;
    for b in 0..200 {
        if b == 10 {
            synth.pluck(0, midi_to_hz(57.0, 432.0), 0.3);
        }
        synth.render(&mut buf);
        det.process(&buf);
        if let Some(e) = det.events().iter().find(|e| e.kind == EventKind::Note) {
            got = Some(e.midi);
        }
    }
    let m = got.expect("no note");
    assert!((m - 57.0).abs() < 0.2, "read {m}");
}
