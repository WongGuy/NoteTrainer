//! The control thread. It owns the audio backend: every driver call (list, open,
//! close) happens on this one thread, as ASIO requires. Other threads talk to it
//! through [`Cmd`] messages.

use std::fmt::Write as _;
use std::sync::atomic::{AtomicBool, Ordering::*};
use std::sync::mpsc::{Receiver, Sender};
use std::sync::Arc;
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

use nt_dsp::{Chords, Event, Params, ScopePoint};
use tokio::sync::{mpsc::UnboundedSender, oneshot};

use crate::capture::{Capture, Shared, StreamSpec};
use crate::protocol::{meter_frame, scope_frame, DeviceInfo, HelperError, Opened, Out, ServerMsg};

pub struct OpenReq {
    pub device: String,
    pub channel: usize,
    pub buffer_size: Option<u32>,
    pub params: Params,
    pub chords: Chords,
}

/// Builds the callback state once the device format is known.
pub type MakeCapture = Box<dyn FnOnce(StreamSpec) -> Capture + Send>;

/// Where a backend reports problems from its own threads.
#[derive(Clone)]
#[cfg_attr(not(feature = "asio"), allow(dead_code))]
pub struct ErrorSink {
    tx: Sender<Cmd>,
    gen: u64,
    shared: Arc<Shared>,
}

#[cfg_attr(not(feature = "asio"), allow(dead_code))]
impl ErrorSink {
    /// A buffer was lost (driver overload). Real-time safe.
    pub fn dropout(&self) {
        self.shared.dropouts.fetch_add(1, Relaxed);
    }
    /// The stream stopped working (device unplugged, driver reset...).
    pub fn fatal(&self, message: String) {
        let _ = self.tx.send(Cmd::StreamFailed { gen: self.gen, message });
    }
}

pub trait ActiveStream {
    /// Frames per callback the driver settled on, if it says.
    fn buffer_size(&self) -> Option<u32>;
    /// Inputs the device has.
    fn input_channels(&self) -> u16;
    fn fake_pluck(&mut self, _midi: f32, _amp: f32, _voice: usize) {}
}

pub trait Backend {
    fn is_fake(&self) -> bool;
    fn list(&mut self) -> Result<Vec<DeviceInfo>, HelperError>;
    /// Open the device and start it. Dropping the returned stream stops it.
    fn open(&mut self, req: &OpenReq, make: MakeCapture, errors: ErrorSink) -> Result<Box<dyn ActiveStream>, HelperError>;
}

#[cfg_attr(not(feature = "asio"), allow(dead_code))]
pub enum Cmd {
    List { reply: oneshot::Sender<Result<(bool, Vec<DeviceInfo>), HelperError>> },
    Open { client: u64, req: OpenReq, out: UnboundedSender<Out>, reply: oneshot::Sender<Result<Opened, HelperError>> },
    Params { client: u64, params: Params, chords: Chords },
    Close { client: u64 },
    FakePluck { midi: f32, amp: f32, voice: usize },
    StreamFailed { gen: u64, message: String },
    Shutdown,
}

struct Active {
    client: u64,
    gen: u64,
    stream: Box<dyn ActiveStream>,
    params: rtrb::Producer<(Params, Chords)>,
    pump: Option<JoinHandle<()>>,
    stop: Arc<AtomicBool>,
    out: UnboundedSender<Out>,
    device: String,
    channel: usize,
}

impl Active {
    /// Stop the device first (no more callbacks), then the forwarding thread.
    fn shut(mut self) {
        drop(self.stream);
        self.stop.store(true, Release);
        if let Some(p) = self.pump.take() {
            p.thread().unpark();
            let _ = p.join();
        }
    }
}

pub fn run(mut backend: Box<dyn Backend>, rx: Receiver<Cmd>, tx: Sender<Cmd>) {
    let mut active: Option<Active> = None;
    let mut cached: Option<Vec<DeviceInfo>> = None;
    let mut gen = 0u64;

    for cmd in rx {
        match cmd {
            Cmd::List { reply } => {
                // Only one ASIO driver can be loaded at a time: while a stream runs,
                // answer from the list made before it started.
                let res = match (&active, &cached) {
                    (Some(_), Some(list)) => Ok(list.clone()),
                    _ => backend.list().inspect(|l| cached = Some(l.clone())),
                };
                let _ = reply.send(res.map(|l| (backend.is_fake(), l)));
            }
            Cmd::Open { client, req, out, reply } => {
                if let Some(a) = active.take() {
                    if a.client != client {
                        let _ = a.out.send(Out::Text(
                            ServerMsg::Closed { reason: "Another page started using the helper" }.json(), // ai-text
                        ));
                    }
                    println!("Closing {}", a.device); // ai-text
                    a.shut();
                }
                if cached.is_none() {
                    cached = backend.list().ok();
                }
                gen += 1;
                let res = open(&mut *backend, req, out, client, gen, &tx);
                let _ = reply.send(res.map(|(a, opened)| {
                    println!(
                        "Opened {} at {} Hz, {} frames per callback, input {}", // ai-text
                        opened.device,
                        opened.sample_rate,
                        opened.callback_frames.map_or("?".into(), |f| f.to_string()),
                        a.device_channel_label()
                    );
                    active = Some(a);
                    opened
                }));
            }
            Cmd::Params { client, params, chords } => {
                if let Some(a) = active.as_mut().filter(|a| a.client == client) {
                    let _ = a.params.push((params, chords));
                }
            }
            Cmd::Close { client } => {
                if active.as_ref().is_some_and(|a| a.client == client) {
                    let a = active.take().unwrap();
                    println!("Closing {}", a.device); // ai-text
                    a.shut();
                }
            }
            Cmd::FakePluck { midi, amp, voice } => {
                if let Some(a) = active.as_mut() {
                    a.stream.fake_pluck(midi, amp, voice);
                }
            }
            Cmd::StreamFailed { gen: g, message } => {
                if active.as_ref().is_some_and(|a| a.gen == g) {
                    let a = active.take().unwrap();
                    eprintln!("Audio stopped: {message}"); // ai-text
                    let _ = a.out.send(HelperError::new("stream_failed", message).to_out());
                    let _ = a.out.send(Out::Text(ServerMsg::Closed { reason: "The audio device stopped" }.json())); // ai-text
                    a.shut();
                    cached = None;
                }
            }
            Cmd::Shutdown => break,
        }
    }
    if let Some(a) = active.take() {
        a.shut();
    }
}

impl Active {
    fn device_channel_label(&self) -> String {
        format!("{} of {}", self.channel + 1, self.stream.input_channels())
    }
}

fn open(
    backend: &mut dyn Backend,
    req: OpenReq,
    out: UnboundedSender<Out>,
    client: u64,
    gen: u64,
    tx: &Sender<Cmd>,
) -> Result<(Active, Opened), HelperError> {
    let shared = Shared::new();
    let stop = Arc::new(AtomicBool::new(false));
    let (params_tx, params_rx) = rtrb::RingBuffer::<(Params, Chords)>::new(16);
    let (events_tx, events_rx) = rtrb::RingBuffer::<Event>::new(512);
    let (scope_tx, scope_rx) = rtrb::RingBuffer::<(u64, ScopePoint)>::new(1024);

    let pump = {
        let (shared, stop, out) = (shared.clone(), stop.clone(), out.clone());
        thread::Builder::new()
            .name("nt-forward".into())
            .spawn(move || forward(events_rx, scope_rx, shared, out, stop))
            .map_err(|e| HelperError::new("failed", e.to_string()))?
    };
    let waker = pump.thread().clone();
    let params = (req.params.sanitized(), req.chords);
    let make: MakeCapture = {
        let shared = shared.clone();
        Box::new(move |spec| Capture::new(spec, params, params_rx, events_tx, scope_tx, shared, waker))
    };
    let errors = ErrorSink { tx: tx.clone(), gen, shared: shared.clone() };

    let stop_pump = |pump: JoinHandle<()>| {
        stop.store(true, Release);
        pump.thread().unpark();
        let _ = pump.join();
    };

    let stream = match backend.open(&req, make, errors) {
        Ok(s) => s,
        Err(e) => {
            stop_pump(pump);
            return Err(e);
        }
    };

    // Wait for audio to actually flow before telling the page it is open.
    let t0 = Instant::now();
    while shared.callbacks.load(Acquire) == 0 {
        if t0.elapsed() > Duration::from_secs(4) {
            drop(stream);
            stop_pump(pump);
            return Err(HelperError::new(
                "no_audio",
                "The device opened but sent no audio. Check the driver's control panel, or try another buffer size.", // ai-text
            ));
        }
        thread::sleep(Duration::from_millis(2));
    }

    let sample_rate = shared.sample_rate.load(Relaxed);
    let latency = shared.latency_frames.load(Relaxed);
    let opened = Opened {
        device: req.device.clone(),
        sample_rate,
        buffer_size: stream.buffer_size(),
        callback_frames: Some(shared.callback_frames.load(Relaxed)).filter(|&f| f > 0),
        input_channels: stream.input_channels(),
        input_latency_frames: (latency != u32::MAX).then_some(latency),
    };
    let active = Active {
        client,
        gen,
        stream,
        params: params_tx,
        pump: Some(pump),
        stop,
        out,
        channel: req.channel,
        device: req.device,
    };
    Ok((active, opened))
}

/// Forwarding thread: sends detector events to the page as soon as the callback
/// wakes it, and the level meter and scope trace about 30 times a second.
fn forward(
    mut events: rtrb::Consumer<Event>,
    mut scope: rtrb::Consumer<(u64, ScopePoint)>,
    shared: Arc<Shared>,
    out: UnboundedSender<Out>,
    stop: Arc<AtomicBool>,
) {
    let mut points: Vec<ScopePoint> = Vec::with_capacity(1024);
    const METER_EVERY: Duration = Duration::from_millis(33);
    let mut next_meter = Instant::now();
    let mut buf = String::with_capacity(1024);
    let num = |x: f32| if x.is_finite() { x } else { 0.0 };
    while !stop.load(Acquire) {
        if !events.is_empty() {
            buf.clear();
            let _ = write!(buf, r#"{{"type":"events","frame":{},"events":["#, shared.frame_pos.load(Acquire));
            let mut first = true;
            while let Ok(e) = events.pop() {
                if !first {
                    buf.push(',');
                }
                first = false;
                let _ = write!(
                    buf,
                    "[{},{},{},{},{},{},{}]",
                    e.kind as u32,
                    e.onset_frame,
                    e.emit_frame,
                    num(e.freq_hz),
                    num(e.midi),
                    num(e.clarity),
                    num(e.level_db).max(-200.0)
                );
            }
            buf.push_str("]}");
            if out.send(Out::Text(buf.clone())).is_err() {
                break;
            }
        }
        let now = Instant::now();
        if now >= next_meter {
            let frame = meter_frame(
                shared.callback_frames.load(Relaxed),
                shared.dropouts.load(Relaxed),
                shared.frame_pos.load(Acquire),
                shared.take_peak(),
                num(shared.level_db()).max(-200.0),
            );
            if out.send(Out::Binary(frame)).is_err() {
                break;
            }
            // Scope points, one frame per run of consecutive indices.
            let hop = shared.scope_hop_frames.load(Relaxed);
            let mut first = 0u64;
            points.clear();
            while let Ok((i, p)) = scope.pop() {
                if !points.is_empty() && i != first + points.len() as u64 {
                    let _ = out.send(Out::Binary(scope_frame(hop, first, &points)));
                    points.clear();
                }
                if points.is_empty() {
                    first = i;
                }
                points.push(p);
            }
            if !points.is_empty() && out.send(Out::Binary(scope_frame(hop, first, &points))).is_err() {
                break;
            }
            next_meter = now + METER_EVERY;
        }
        thread::park_timeout(next_meter.saturating_duration_since(Instant::now()));
    }
}
