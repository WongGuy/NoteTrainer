// Debug helper: cargo run -p nt-dsp --features trace --example trace_one -- <sr> <midi>
use nt_dsp::synth::GuitarSynth;
use nt_dsp::{midi_to_hz, Detector, EventKind, Params};
fn main() {
    let a: Vec<String> = std::env::args().collect();
    let sr: f32 = a.get(1).map(|s| s.parse().unwrap()).unwrap_or(44100.0);
    let midi: f32 = a.get(2).map(|s| s.parse().unwrap()).unwrap_or(64.0);
    let mut synth = GuitarSynth::new(sr, 6, 7);
    synth.noise_amp = 10f32.powf(-75.0 / 20.0);
    let mut det = Detector::new(sr, Params::default());
    let mut buf = vec![0.0f32; 128];
    for b in 0..400 {
        if b == 20 { synth.pluck(5, midi_to_hz(midi, 440.0), 0.3); }
        synth.render(&mut buf);
        det.process(&buf);
        for e in det.events() {
            if e.kind != EventKind::Pitch { println!("{:?} midi={:.2} lat={:.1}ms", e.kind, e.midi, (e.emit_frame - e.onset_frame) as f32 * 1000.0 / sr); }
        }
    }
}
