//! Proves `Detector::process` and `set_params` never allocate (real-time safety).
//! Lives in its own test binary because it installs a global allocator.

use std::alloc::{GlobalAlloc, Layout, System};
use std::cell::Cell;
use std::sync::atomic::{AtomicUsize, Ordering};

use nt_dsp::synth::GuitarSynth;
use nt_dsp::{Chords, Detector, Params};

struct Counting;
static ALLOCS: AtomicUsize = AtomicUsize::new(0);
thread_local! {
    static ARMED: Cell<bool> = const { Cell::new(false) };
}

unsafe impl GlobalAlloc for Counting {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        if ARMED.with(|a| a.get()) {
            ALLOCS.fetch_add(1, Ordering::SeqCst);
        }
        System.alloc(layout)
    }
    unsafe fn dealloc(&self, ptr: *mut u8, layout: Layout) {
        System.dealloc(ptr, layout)
    }
    unsafe fn realloc(&self, ptr: *mut u8, layout: Layout, new_size: usize) -> *mut u8 {
        if ARMED.with(|a| a.get()) {
            ALLOCS.fetch_add(1, Ordering::SeqCst);
        }
        System.realloc(ptr, layout, new_size)
    }
}

#[global_allocator]
static GLOBAL: Counting = Counting;

#[test]
fn process_does_not_allocate() {
    for sr in [44100.0f32, 48000.0, 96000.0, 192000.0] {
        let mut det = Detector::new(sr, Params::default());
        let mut synth = GuitarSynth::new(sr, 6, 1);
        let mut buf = vec![0.0f32; 256];
        let mut tuner = Params::default();
        tuner.tuner_mode = 1.0;

        ARMED.with(|a| a.set(true));
        for b in 0..6000 {
            if b % 40 == 0 {
                synth.pluck(b % 6, 82.41 * (1.0 + (b % 24) as f32 / 12.0), 0.3);
            }
            if b == 1000 {
                det.set_params(tuner);
            }
            if b == 1200 {
                // Strums, too: every string at once, with a chord to compare them with.
                det.set_params(Params { ringing: 1.0, chord1: 43.0, chord2: 47.0, chord3: 50.0, chord4: 55.0, ..Params::default() });
            }
            if b == 3600 {
                // And with many chords it may be.
                let ways: [[u8; 4]; 12] = std::array::from_fn(|i| [43, 47, 50, 55].map(|m| m + i as u8));
                det.set_chords(&Chords::new(1, ways.iter().map(|w| w.as_slice())));
            }
            if b > 1200 && b % 160 == 0 {
                (0..6).for_each(|v| synth.pluck(v, 98.0 * (1.0 + v as f32 / 4.0), 0.2));
            }
            synth.render(&mut buf);
            det.process_strided(&buf, 2, 0);
            let _ = det.events().len();
            let _ = det.take_peak();
        }
        ARMED.with(|a| a.set(false));
        assert_eq!(ALLOCS.load(Ordering::SeqCst), 0, "allocated during process at {sr} Hz");
    }
}
