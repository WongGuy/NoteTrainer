//! Write a WAV of synthesized guitar plucks (used as Chrome's fake microphone in
//! the end-to-end tests).
//!
//!   cargo run --release -p nt-dsp --example make_wav -- out.wav [gap_ms] [midi ...]
//!
//! A midi of 0 is a rest: `gap_ms` with nothing ringing.

use nt_dsp::synth::GuitarSynth;
use std::io::Write;

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let path = args.first().expect("usage: make_wav out.wav [gap_ms] [midi ...]");
    let gap_ms: f32 = args.get(1).map(|s| s.parse().expect("gap_ms")).unwrap_or(500.0);
    let notes: Vec<f32> = if args.len() > 2 {
        args[2..].iter().map(|s| s.parse().expect("midi")).collect()
    } else {
        vec![45.0] // A2
    };
    let sr = 48_000u32;
    let gap = (gap_ms / 1000.0 * sr as f32) as usize;
    let mut synth = GuitarSynth::new(sr as f32, 2, 7);
    synth.noise_amp = 10f32.powf(-70.0 / 20.0);
    let mut pcm: Vec<i16> = Vec::with_capacity(gap * notes.len());
    for (i, &m) in notes.iter().enumerate() {
        synth.mute((i + 1) % 2);
        if m > 0.0 {
            synth.pluck(i % 2, nt_dsp::midi_to_hz(m, 440.0), 0.35);
        } else {
            synth.mute(i % 2);
        }
        for _ in 0..gap {
            pcm.push((synth.next().clamp(-1.0, 1.0) * 32767.0) as i16);
        }
    }
    let data_len = (pcm.len() * 2) as u32;
    let mut f = std::fs::File::create(path).expect("create wav");
    let mut h = Vec::with_capacity(44);
    h.extend_from_slice(b"RIFF");
    h.extend_from_slice(&(36 + data_len).to_le_bytes());
    h.extend_from_slice(b"WAVEfmt ");
    h.extend_from_slice(&16u32.to_le_bytes());
    h.extend_from_slice(&1u16.to_le_bytes()); // PCM
    h.extend_from_slice(&1u16.to_le_bytes()); // mono
    h.extend_from_slice(&sr.to_le_bytes());
    h.extend_from_slice(&(sr * 2).to_le_bytes());
    h.extend_from_slice(&2u16.to_le_bytes());
    h.extend_from_slice(&16u16.to_le_bytes());
    h.extend_from_slice(b"data");
    h.extend_from_slice(&data_len.to_le_bytes());
    f.write_all(&h).unwrap();
    let bytes: Vec<u8> = pcm.iter().flat_map(|s| s.to_le_bytes()).collect();
    f.write_all(&bytes).unwrap();
    println!("wrote {path}: {} notes, {:.1} s", notes.len(), pcm.len() as f32 / sr as f32);
}
