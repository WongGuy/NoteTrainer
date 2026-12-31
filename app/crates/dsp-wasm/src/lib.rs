//! Plain C-ABI exports of the detector for the browser's AudioWorklet.
//!
//! No wasm-bindgen: the worklet instantiates the module synchronously and talks
//! to it through a few fixed buffers in linear memory.
//!
//! Usage from JS (one module instance per AudioWorkletProcessor):
//! 1. `nt_default_params()`, then read `nt_param_count()` floats at `nt_params_ptr()`.
//! 2. Write settings to the params buffer, call `nt_init(sampleRate)`.
//! 3. Per block: copy up to `nt_input_capacity()` samples to `nt_input_ptr()`,
//!    call `nt_process(n)`; it returns how many events were written at
//!    `nt_events_ptr()`, each `EVENT_STRIDE` f64 values:
//!    `[kind, onset_frame, emit_frame, freq_hz, midi, clarity, level_db]`.
//! 4. After editing the params buffer, call `nt_apply_params()`.
//! 5. For a chord that may be played in many ways: write up to `nt_chords_capacity()` of
//!    them at `nt_chords_ptr()`, 6 MIDI notes each (0 = none), and call `nt_set_chords(id, n)`.
//!    A strum is then reported with `freq_hz` = that id and `midi` = which of them it was.
//! 6. Scope trace: `nt_scope_count()` points so far; point `i` is the 3 x 4 bytes
//!    `[f32 level_db, f32 onset_db, u32 flags]` at index `i % nt_scope_len()` of
//!    `nt_scope_ptr()`, while `i >= count - len`. Each covers `nt_scope_hop_frames()` frames.
//!
//! All memory is allocated in `nt_init`, never during `nt_process`.

use core::cell::UnsafeCell;
use nt_dsp::ringing::{CHORDS_MAX, CHORD_MAX};
use nt_dsp::{Chords, Detector, Params, ScopePoint, MAX_EVENTS, SCOPE_LEN};

pub const INPUT_CAPACITY: usize = 4096;
pub const EVENT_STRIDE: usize = 7;

struct State {
    detector: Option<Detector>,
    input: [f32; INPUT_CAPACITY],
    params: [f32; Params::COUNT],
    chords: [u8; CHORDS_MAX * CHORD_MAX],
    events: [f64; MAX_EVENTS * EVENT_STRIDE],
}

struct Global(UnsafeCell<State>);
// SAFETY: a wasm32 module instance is single-threaded; each worklet owns its instance.
unsafe impl Sync for Global {}

static STATE: Global = Global(UnsafeCell::new(State {
    detector: None,
    input: [0.0; INPUT_CAPACITY],
    params: [0.0; Params::COUNT],
    chords: [0; CHORDS_MAX * CHORD_MAX],
    events: [0.0; MAX_EVENTS * EVENT_STRIDE],
}));

#[allow(clippy::mut_from_ref)]
fn st() -> &'static mut State {
    // SAFETY: single-threaded, and no export holds the reference across calls.
    unsafe { &mut *STATE.0.get() }
}

#[no_mangle]
pub extern "C" fn nt_param_count() -> u32 {
    Params::COUNT as u32
}

#[no_mangle]
pub extern "C" fn nt_params_ptr() -> *mut f32 {
    st().params.as_mut_ptr()
}

/// Write the default settings into the params buffer.
#[no_mangle]
pub extern "C" fn nt_default_params() {
    st().params = Params::default().to_array();
}

#[no_mangle]
pub extern "C" fn nt_init(sample_rate: f32) {
    let s = st();
    let p = Params::from_array(&s.params);
    s.detector = Some(Detector::new(sample_rate, p));
}

#[no_mangle]
pub extern "C" fn nt_apply_params() {
    let s = st();
    let p = Params::from_array(&s.params);
    if let Some(d) = s.detector.as_mut() {
        d.set_params(p);
    }
}

#[no_mangle]
pub extern "C" fn nt_chords_ptr() -> *mut u8 {
    st().chords.as_mut_ptr()
}

#[no_mangle]
pub extern "C" fn nt_chords_capacity() -> u32 {
    CHORDS_MAX as u32
}

#[no_mangle]
pub extern "C" fn nt_set_chords(id: u32, n: u32) {
    let s = st();
    let chords = Chords::from_rows(id, &s.chords[..(n as usize).min(CHORDS_MAX) * CHORD_MAX]);
    if let Some(d) = s.detector.as_mut() {
        d.set_chords(&chords);
    }
}

#[no_mangle]
pub extern "C" fn nt_input_ptr() -> *mut f32 {
    st().input.as_mut_ptr()
}

#[no_mangle]
pub extern "C" fn nt_input_capacity() -> u32 {
    INPUT_CAPACITY as u32
}

#[no_mangle]
pub extern "C" fn nt_events_ptr() -> *const f64 {
    st().events.as_ptr()
}

#[no_mangle]
pub extern "C" fn nt_event_stride() -> u32 {
    EVENT_STRIDE as u32
}

#[no_mangle]
pub extern "C" fn nt_process(n: u32) -> u32 {
    let s = st();
    let Some(d) = s.detector.as_mut() else { return 0 };
    let n = (n as usize).min(INPUT_CAPACITY);
    d.process(&s.input[..n]);
    let evs = d.events();
    for (i, e) in evs.iter().enumerate() {
        let o = i * EVENT_STRIDE;
        s.events[o] = e.kind as u32 as f64;
        s.events[o + 1] = e.onset_frame as f64;
        s.events[o + 2] = e.emit_frame as f64;
        s.events[o + 3] = e.freq_hz as f64;
        s.events[o + 4] = e.midi as f64;
        s.events[o + 5] = e.clarity as f64;
        s.events[o + 6] = e.level_db as f64;
    }
    evs.len() as u32
}

/// Largest absolute input sample since the last call.
#[no_mangle]
pub extern "C" fn nt_take_peak() -> f32 {
    st().detector.as_mut().map_or(0.0, |d| d.take_peak())
}

#[no_mangle]
pub extern "C" fn nt_level_db() -> f32 {
    st().detector.as_ref().map_or(-120.0, |d| d.level_db())
}

#[no_mangle]
pub extern "C" fn nt_scope_ptr() -> *const ScopePoint {
    st().detector.as_ref().map_or(core::ptr::null(), |d| d.scope().as_ptr())
}

#[no_mangle]
pub extern "C" fn nt_scope_len() -> u32 {
    SCOPE_LEN as u32
}

#[no_mangle]
pub extern "C" fn nt_scope_count() -> f64 {
    st().detector.as_ref().map_or(0.0, |d| d.scope_count() as f64)
}

#[no_mangle]
pub extern "C" fn nt_scope_hop_frames() -> u32 {
    st().detector.as_ref().map_or(0, |d| d.scope_hop_frames() as u32)
}

#[no_mangle]
pub extern "C" fn nt_frame_pos() -> f64 {
    st().detector.as_ref().map_or(0.0, |d| d.frame_pos() as f64)
}
