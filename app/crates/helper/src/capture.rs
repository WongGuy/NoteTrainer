//! The audio-callback side: runs the detector on each block. Real-time safe:
//! no allocation, no locks, no I/O. Results leave through a lock-free ring and atomics.

use std::sync::atomic::{AtomicU32, AtomicU64, Ordering::*};
use std::sync::Arc;
use std::thread::Thread;
use std::time::Duration;

#[cfg(feature = "asio")]
use cpal::Sample;
use nt_dsp::{Chords, Detector, Event, Params, ScopePoint, SCOPE_LEN};

/// Live numbers the callback publishes for the meter and the page's clock.
pub struct Shared {
    /// Set once the device format is known.
    pub sample_rate: AtomicU32,
    pub frame_pos: AtomicU64,
    pub peak_bits: AtomicU32,
    pub level_bits: AtomicU32,
    pub callback_frames: AtomicU32,
    pub dropouts: AtomicU32,
    /// Input latency in frames; `u32::MAX` while unknown.
    pub latency_frames: AtomicU32,
    pub callbacks: AtomicU64,
    pub events_lost: AtomicU32,
    /// Device frames per scope point.
    pub scope_hop_frames: AtomicU32,
}

impl Shared {
    pub fn new() -> Arc<Self> {
        Arc::new(Self {
            sample_rate: AtomicU32::new(0),
            frame_pos: AtomicU64::new(0),
            peak_bits: AtomicU32::new(0),
            level_bits: AtomicU32::new((-120f32).to_bits()),
            callback_frames: AtomicU32::new(0),
            dropouts: AtomicU32::new(0),
            latency_frames: AtomicU32::new(u32::MAX),
            callbacks: AtomicU64::new(0),
            events_lost: AtomicU32::new(0),
            scope_hop_frames: AtomicU32::new(0),
        })
    }
    pub fn take_peak(&self) -> f32 {
        f32::from_bits(self.peak_bits.swap(0, AcqRel))
    }
    pub fn level_db(&self) -> f32 {
        f32::from_bits(self.level_bits.load(Acquire))
    }
}

/// The format the device was opened with, known only once it is open.
#[derive(Clone, Copy, Debug)]
pub struct StreamSpec {
    pub sample_rate: u32,
    /// Interleaved channels in each callback buffer.
    pub channels: usize,
    /// Which of them is the guitar.
    pub channel: usize,
}

#[cfg_attr(not(feature = "asio"), allow(dead_code))]
pub struct Capture {
    det: Detector,
    params: rtrb::Consumer<(Params, Chords)>,
    events: rtrb::Producer<Event>,
    /// Scope points (with their index) for the settings page's live view.
    scope: rtrb::Producer<(u64, ScopePoint)>,
    scope_read: u64,
    shared: Arc<Shared>,
    /// The thread that forwards events to the page; woken when there are some.
    waker: Thread,
    scratch: Box<[f32]>,
    channels: usize,
    channel: usize,
    sample_rate: f32,
    pushed: bool,
}

impl Capture {
    pub fn new(
        spec: StreamSpec,
        (params, chords): (Params, Chords),
        params_rx: rtrb::Consumer<(Params, Chords)>,
        events_tx: rtrb::Producer<Event>,
        scope_tx: rtrb::Producer<(u64, ScopePoint)>,
        shared: Arc<Shared>,
        waker: Thread,
    ) -> Self {
        let channels = spec.channels.max(1);
        shared.sample_rate.store(spec.sample_rate, Release);
        let mut det = Detector::new(spec.sample_rate as f32, params.sanitized());
        det.set_chords(&chords);
        Self {
            det,
            params: params_rx,
            events: events_tx,
            scope: scope_tx,
            scope_read: 0,
            shared,
            waker,
            scratch: vec![0.0; 4096].into_boxed_slice(),
            channels,
            channel: spec.channel.min(channels - 1),
            sample_rate: spec.sample_rate as f32,
            pushed: false,
        }
    }

    fn begin(&mut self) {
        let mut latest = None;
        while let Ok(p) = self.params.pop() {
            latest = Some(p);
        }
        if let Some((p, chords)) = latest {
            self.det.set_params(p.sanitized());
            self.det.set_chords(&chords);
        }
        self.pushed = false;
    }

    fn push_events(&mut self) {
        for e in self.det.events() {
            if self.events.push(*e).is_err() {
                self.shared.events_lost.fetch_add(1, Relaxed);
            } else {
                self.pushed = true;
            }
        }
    }

    fn finish(&mut self, frames: usize, latency: Option<Duration>) {
        let s = &self.shared;
        s.peak_bits.fetch_max(self.det.take_peak().to_bits(), AcqRel);
        s.level_bits.store(self.det.level_db().to_bits(), Release);
        s.callback_frames.store(frames as u32, Relaxed);
        let count = self.det.scope_count();
        let from = self.scope_read.max(count.saturating_sub(SCOPE_LEN as u64));
        for i in from..count {
            // A full ring just drops points: the scope is for looking at, not for detection.
            let _ = self.scope.push((i, self.det.scope()[(i as usize) % SCOPE_LEN]));
        }
        self.scope_read = count;
        s.scope_hop_frames.store(self.det.scope_hop_frames() as u32, Relaxed);
        if let Some(l) = latency {
            s.latency_frames.store((l.as_secs_f32() * self.sample_rate).round() as u32, Relaxed);
        }
        s.frame_pos.store(self.det.frame_pos(), Release);
        s.callbacks.fetch_add(1, Release);
        if self.pushed {
            self.waker.unpark();
        }
    }

    /// One interleaved `f32` buffer.
    pub fn process_f32(&mut self, data: &[f32], latency: Option<Duration>) {
        self.begin();
        self.det.process_strided(data, self.channels, self.channel);
        self.push_events();
        self.finish(data.len() / self.channels, latency);
    }

    /// One interleaved buffer in any other sample format.
    #[cfg(feature = "asio")]
    pub fn process_samples<T: Sample>(&mut self, data: &[T], latency: Option<Duration>)
    where
        f32: cpal::FromSample<T>,
    {
        self.begin();
        let frames = data.len() / self.channels;
        let mut f = 0;
        while f < frames {
            let n = (frames - f).min(self.scratch.len());
            for i in 0..n {
                self.scratch[i] = data[(f + i) * self.channels + self.channel].to_sample::<f32>();
            }
            self.det.process(&self.scratch[..n]);
            self.push_events();
            f += n;
        }
        self.finish(frames, latency);
    }
}
