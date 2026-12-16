//! ASIO devices through cpal. Only ever used from the control thread.

use std::time::Duration;

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{BufferSize, ErrorKind, SampleFormat, StreamConfig, SupportedBufferSize};

use crate::capture::StreamSpec;
use crate::control::{ActiveStream, Backend, ErrorSink, MakeCapture, OpenReq};
use crate::protocol::{BufRange, DeviceInfo, HelperError};

pub struct AsioBackend {
    host: cpal::Host,
}

impl AsioBackend {
    pub fn new() -> Result<Self, String> {
        let host = cpal::host_from_id(cpal::HostId::Asio).map_err(|e| format!("ASIO is not available: {e}"))?; // ai-text
        Ok(Self { host })
    }

    fn find(&self, name: &str) -> Result<cpal::Device, HelperError> {
        let devices = self.host.input_devices().map_err(|e| map_err(&e))?;
        for d in devices {
            if d.to_string() == name {
                return Ok(d);
            }
        }
        Err(HelperError::new("not_found", format!("No ASIO device called \"{name}\" (is it plugged in?)"))) // ai-text
    }
}

fn map_err(e: &cpal::Error) -> HelperError {
    let detail = e.to_string();
    match e.kind() {
        ErrorKind::DeviceBusy => HelperError::new(
            "busy",
            format!("The device is busy. Close other programs using it (your DAW, for example) and try again. ({detail})"), // ai-text
        ),
        ErrorKind::DeviceNotAvailable => HelperError::new("not_found", format!("The device is not available. ({detail})")), // ai-text
        ErrorKind::UnsupportedConfig => HelperError::new(
            "unsupported",
            format!("The driver refused these settings; try \"Driver setting\" for the buffer size. ({detail})"), // ai-text
        ),
        _ => HelperError::new(
            "failed",
            format!("Could not open the device. If another program is using it, close that first. ({detail})"), // ai-text
        ),
    }
}

fn max_inputs(device: &cpal::Device) -> (u16, Option<BufRange>) {
    let mut inputs = 0;
    let mut range = None;
    if let Ok(configs) = device.supported_input_configs() {
        for c in configs {
            inputs = inputs.max(c.channels());
            if let SupportedBufferSize::Range { min, max } = c.buffer_size() {
                range = Some(BufRange { min: *min, max: *max });
            }
        }
    }
    (inputs, range)
}

impl Backend for AsioBackend {
    fn is_fake(&self) -> bool {
        false
    }

    fn list(&mut self) -> Result<Vec<DeviceInfo>, HelperError> {
        let mut out = Vec::new();
        for d in self.host.input_devices().map_err(|e| map_err(&e))? {
            let (inputs, buffer_size) = max_inputs(&d);
            if inputs == 0 {
                continue;
            }
            let default_sample_rate = d.default_input_config().map(|c| c.sample_rate()).unwrap_or(48_000);
            out.push(DeviceInfo { name: d.to_string(), inputs, default_sample_rate, buffer_size });
        }
        Ok(out)
    }

    fn open(&mut self, req: &OpenReq, make: MakeCapture, errors: ErrorSink) -> Result<Box<dyn ActiveStream>, HelperError> {
        let device = self.find(&req.device)?;
        let (inputs, _) = max_inputs(&device);
        if req.channel >= inputs as usize {
            return Err(HelperError::new("bad_channel", format!("{} has {inputs} inputs", req.device))); // ai-text
        }
        let default = device.default_input_config().map_err(|e| map_err(&e))?;
        let format = default.sample_format();
        if !matches!(
            format,
            SampleFormat::F32 | SampleFormat::F64 | SampleFormat::I16 | SampleFormat::I24 | SampleFormat::I32
        ) {
            return Err(HelperError::new("unsupported", format!("Unsupported sample format {format}"))); // ai-text
        }
        // ASIO opens inputs 0..n, so open up to the one we want.
        let channels = req.channel + 1;
        let config = StreamConfig {
            channels: channels as u16,
            sample_rate: default.sample_rate(),
            buffer_size: req.buffer_size.map_or(BufferSize::Default, BufferSize::Fixed),
        };
        let mut cap = make(StreamSpec { sample_rate: config.sample_rate, channels, channel: req.channel });
        let data_errors = errors.clone();
        let stream = device
            .build_input_stream_raw(
                config,
                format,
                move |data: &cpal::Data, info: &cpal::InputCallbackInfo| {
                    let ts = info.timestamp();
                    let latency = ts.callback.checked_duration_since(ts.capture);
                    let ok = match data.sample_format() {
                        SampleFormat::F32 => data.as_slice::<f32>().map(|d| cap.process_f32(d, latency)),
                        SampleFormat::I32 => data.as_slice::<i32>().map(|d| cap.process_samples(d, latency)),
                        SampleFormat::I24 => data.as_slice::<cpal::I24>().map(|d| cap.process_samples(d, latency)),
                        SampleFormat::I16 => data.as_slice::<i16>().map(|d| cap.process_samples(d, latency)),
                        SampleFormat::F64 => data.as_slice::<f64>().map(|d| cap.process_samples(d, latency)),
                        _ => None,
                    };
                    if ok.is_none() {
                        data_errors.dropout();
                    }
                },
                move |err: cpal::Error| match err.kind() {
                    ErrorKind::Xrun => errors.dropout(),
                    _ => errors.fatal(err.to_string()),
                },
                Some(Duration::from_secs(5)),
            )
            .map_err(|e| map_err(&e))?;
        stream.play().map_err(|e| map_err(&e))?;
        Ok(Box::new(AsioStream { buffer: stream.buffer_size().ok(), stream, inputs }))
    }
}

struct AsioStream {
    // Dropped (and so stopped) on the control thread, which created it.
    stream: cpal::Stream,
    buffer: Option<u32>,
    inputs: u16,
}

impl ActiveStream for AsioStream {
    fn buffer_size(&self) -> Option<u32> {
        self.buffer
    }
    fn input_channels(&self) -> u16 {
        self.inputs
    }
}

impl Drop for AsioStream {
    fn drop(&mut self) {
        let _ = self.stream.pause();
    }
}
