//! A pretend audio device for tests and demos: a synthesized guitar on input 1,
//! silence on input 2, delivered in real-time-paced callbacks like a driver.
//!
//! Like ASIO, it must only be touched from the control thread; it panics
//! otherwise, so tests catch any code that breaks that rule.

use std::sync::atomic::{AtomicBool, Ordering::*};
use std::sync::Arc;
use std::thread::{self, JoinHandle, ThreadId};
use std::time::{Duration, Instant};

use nt_dsp::synth::GuitarSynth;

use crate::capture::StreamSpec;
use crate::control::{ActiveStream, Backend, ErrorSink, MakeCapture, OpenReq};
use crate::protocol::{BufRange, DeviceInfo, HelperError};

pub const FAKE_NAME: &str = "NoteTrainer test guitar (fake)"; // ai-text
const RATE: u32 = 48_000;
const INPUTS: u16 = 2;
const VOICES: usize = 6;

pub struct FakeBackend {
    owner: ThreadId,
    noise_db: f32,
}

impl FakeBackend {
    pub fn new(noise_db: f32) -> Self {
        Self { owner: thread::current().id(), noise_db }
    }
}

fn check_thread(owner: ThreadId, what: &str) {
    assert_eq!(
        thread::current().id(),
        owner,
        "fake device: {what} called off the control thread (real ASIO drivers require one thread)"
    );
}

impl Backend for FakeBackend {
    fn is_fake(&self) -> bool {
        true
    }

    fn list(&mut self) -> Result<Vec<DeviceInfo>, HelperError> {
        check_thread(self.owner, "list");
        Ok(vec![DeviceInfo {
            name: FAKE_NAME.into(),
            inputs: INPUTS,
            default_sample_rate: RATE,
            buffer_size: Some(BufRange { min: 16, max: 2048 }),
        }])
    }

    fn open(&mut self, req: &OpenReq, make: MakeCapture, errors: ErrorSink) -> Result<Box<dyn ActiveStream>, HelperError> {
        check_thread(self.owner, "open");
        if req.device != FAKE_NAME {
            return Err(HelperError::new("not_found", format!("No device called \"{}\"", req.device))); // ai-text
        }
        if req.channel >= INPUTS as usize {
            return Err(HelperError::new("bad_channel", format!("The device has {INPUTS} inputs"))); // ai-text
        }
        let buffer = req.buffer_size.unwrap_or(64).clamp(16, 2048) as usize;
        let mut cap = make(StreamSpec { sample_rate: RATE, channels: INPUTS as usize, channel: req.channel });
        let stop = Arc::new(AtomicBool::new(false));
        let (plucks_tx, mut plucks_rx) = rtrb::RingBuffer::<(usize, f32, f32)>::new(64);
        let noise_amp = 10f32.powf(self.noise_db / 20.0);
        let thread = {
            let stop = stop.clone();
            thread::Builder::new()
                .name("nt-fake-device".into())
                .spawn(move || {
                    let mut synth = GuitarSynth::new(RATE as f32, VOICES, 0x5eed);
                    synth.noise_amp = noise_amp;
                    let mut buf = vec![0f32; buffer * INPUTS as usize];
                    let period = Duration::from_secs_f64(buffer as f64 / RATE as f64);
                    // Pretend the converter and driver add two buffers of latency.
                    let latency = period * 2;
                    let mut due = Instant::now() + period;
                    while !stop.load(Acquire) {
                        while let Ok((voice, hz, amp)) = plucks_rx.pop() {
                            synth.pluck(voice % VOICES, hz, amp);
                        }
                        for frame in buf.chunks_exact_mut(INPUTS as usize) {
                            frame[0] = synth.next();
                            frame[1] = 0.0;
                        }
                        // A real driver hands over a buffer once it has been recorded.
                        loop {
                            let now = Instant::now();
                            if now >= due {
                                break;
                            }
                            thread::sleep(due - now);
                        }
                        cap.process_f32(&buf, Some(latency));
                        due += period;
                        let now = Instant::now();
                        if now > due + period * 8 {
                            errors.dropout(); // fell far behind (machine stalled): skip ahead
                            due = now + period;
                        }
                    }
                })
                .map_err(|e| HelperError::new("failed", e.to_string()))?
        };
        println!("Fake device: plucks arrive on input 1 at {RATE} Hz, {buffer} frames per callback"); // ai-text
        Ok(Box::new(FakeStream { owner: self.owner, stop, thread: Some(thread), plucks: plucks_tx, buffer: buffer as u32 }))
    }
}

struct FakeStream {
    owner: ThreadId,
    stop: Arc<AtomicBool>,
    thread: Option<JoinHandle<()>>,
    plucks: rtrb::Producer<(usize, f32, f32)>,
    buffer: u32,
}

impl ActiveStream for FakeStream {
    fn buffer_size(&self) -> Option<u32> {
        Some(self.buffer)
    }
    fn input_channels(&self) -> u16 {
        INPUTS
    }
    fn fake_pluck(&mut self, midi: f32, amp: f32, voice: usize) {
        check_thread(self.owner, "pluck");
        let hz = nt_dsp::midi_to_hz(midi, 440.0);
        let _ = self.plucks.push((voice, hz, amp.clamp(0.0, 1.0)));
    }
}

impl Drop for FakeStream {
    fn drop(&mut self) {
        check_thread(self.owner, "close");
        self.stop.store(true, Release);
        if let Some(t) = self.thread.take() {
            let _ = t.join();
        }
    }
}
