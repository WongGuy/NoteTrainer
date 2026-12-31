//! Turtlepick signal processing.
//!
//! One detector, compiled two ways: natively into the Windows ASIO helper and to
//! WebAssembly for the browser's AudioWorklet. Both paths therefore detect notes
//! identically.
//!
//! Design (see `detector.rs` for details):
//! 1. A pick is found from a sudden jump in level (broadband and high-frequency).
//! 2. Pitch is measured only from the sound *after* that pick, with YIN, retried
//!    every few milliseconds on a growing window until enough consecutive
//!    estimates agree. High notes are reported within ~10 ms of the pick, low
//!    notes within ~30 ms.
//! 3. Each note carries the audio frame of its pick, so the app can time answers
//!    from the pick itself rather than from when detection finished.
//!
//! For the Chords drill, where strings ring on under each other, `ringing.rs` takes the
//! place of 1 and 2.
//!
//! `process` never allocates, locks or does I/O, so it is safe on a real-time thread.

pub mod detector;
pub mod params;
pub mod ringing;
pub mod synth;
pub mod wav;

pub use detector::{Detector, Event, EventKind, ScopePoint, MAX_EVENTS, SCOPE_LEN};
pub use params::Params;
pub use ringing::Chords;

/// Lowest `min_freq_hz` the detector supports. Buffers are sized for this up
/// front, so changing settings never allocates. 25 Hz leaves room for a 5-string bass.
pub const MIN_FREQ_FLOOR_HZ: f32 = 25.0;

/// Convert a frequency to a fractional MIDI note number.
#[inline]
pub fn hz_to_midi(freq_hz: f32, a4_hz: f32) -> f32 {
    69.0 + 12.0 * (freq_hz / a4_hz).log2()
}

/// Convert a fractional MIDI note number to a frequency.
#[inline]
pub fn midi_to_hz(midi: f32, a4_hz: f32) -> f32 {
    a4_hz * 2f32.powf((midi - 69.0) / 12.0)
}
