//! Messages between the web page and the helper (protocol v1).
//!
//! JSON text frames, plus binary frames (little-endian):
//! - level meter: `u8 type=1, u8 0, u16 callbackFrames, u32 dropouts, f64 frame,
//!   f32 peak, f32 levelDb` (24 bytes).
//! - scope trace: `u8 type=2, u8 0, u16 count, u32 hopFrames, f64 firstIndex`, then
//!   `count` x `f32 levelDb, f32 onsetDb, u32 flags`. Point `i` covers device frames
//!   `i * hopFrames ..`.

use nt_dsp::{Chords, Params, ScopePoint};
use serde::{Deserialize, Serialize};

pub const PROTOCOL: u32 = 1;

#[derive(Deserialize, Debug)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ClientMsg {
    Hello {
        #[serde(default)]
        #[allow(dead_code)]
        version: u32,
    },
    Open {
        device: String,
        #[serde(default)]
        channel: usize,
        #[serde(default, rename = "bufferSize")]
        buffer_size: Option<u32>,
        #[serde(default)]
        params: Params,
        #[serde(default)]
        chords: Asked,
    },
    Params {
        params: Params,
        #[serde(default)]
        chords: Asked,
    },
    Close,
    /// Fake device only: pluck a synthesized string.
    FakePluck {
        midi: f32,
        #[serde(default = "default_amp")]
        amp: f32,
        #[serde(default)]
        voice: usize,
    },
}

/// Every way to play the chord asked for, as MIDI notes. Empty: there is only the one in the settings.
#[derive(Deserialize, Debug, Default)]
pub struct Asked {
    id: u32,
    list: Vec<Vec<u8>>,
}

impl Asked {
    pub fn chords(&self) -> Chords {
        Chords::new(self.id, self.list.iter().map(|c| c.as_slice()))
    }
}

fn default_amp() -> f32 {
    0.3
}

#[derive(Serialize, Clone, Copy, Debug)]
pub struct BufRange {
    pub min: u32,
    pub max: u32,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct DeviceInfo {
    pub name: String,
    pub inputs: u16,
    pub default_sample_rate: u32,
    pub buffer_size: Option<BufRange>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Opened {
    pub device: String,
    pub sample_rate: u32,
    pub buffer_size: Option<u32>,
    pub callback_frames: Option<u32>,
    pub input_channels: u16,
    pub input_latency_frames: Option<u32>,
}

#[derive(Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ServerMsg<'a> {
    Hello {
        version: u32,
        fake: bool,
        devices: &'a [DeviceInfo],
    },
    Opened(&'a Opened),
    Closed {
        reason: &'a str,
    },
    Error {
        code: &'a str,
        message: &'a str,
    },
}

impl ServerMsg<'_> {
    pub fn json(&self) -> String {
        serde_json::to_string(self).expect("server messages always serialize")
    }
}

/// What goes out on a client's socket.
#[derive(Debug)]
pub enum Out {
    Text(String),
    Binary(Vec<u8>),
}

/// An error to show the user.
#[derive(Debug, Clone)]
pub struct HelperError {
    pub code: &'static str,
    pub message: String,
}

impl HelperError {
    pub fn new(code: &'static str, message: impl Into<String>) -> Self {
        Self { code, message: message.into() }
    }
    pub fn to_out(&self) -> Out {
        Out::Text(ServerMsg::Error { code: self.code, message: &self.message }.json())
    }
}

pub fn meter_frame(callback_frames: u32, dropouts: u32, frame: u64, peak: f32, level_db: f32) -> Vec<u8> {
    let mut b = Vec::with_capacity(24);
    b.push(1u8);
    b.push(0u8);
    b.extend_from_slice(&(callback_frames.min(u16::MAX as u32) as u16).to_le_bytes());
    b.extend_from_slice(&dropouts.to_le_bytes());
    b.extend_from_slice(&(frame as f64).to_le_bytes());
    b.extend_from_slice(&peak.to_le_bytes());
    b.extend_from_slice(&level_db.to_le_bytes());
    b
}

pub fn scope_frame(hop_frames: u32, first_index: u64, points: &[ScopePoint]) -> Vec<u8> {
    let points = &points[..points.len().min(u16::MAX as usize)];
    let mut b = Vec::with_capacity(16 + 12 * points.len());
    b.push(2u8);
    b.push(0u8);
    b.extend_from_slice(&(points.len() as u16).to_le_bytes());
    b.extend_from_slice(&hop_frames.to_le_bytes());
    b.extend_from_slice(&(first_index as f64).to_le_bytes());
    for p in points {
        let num = |x: f32| if x.is_finite() { x.max(-200.0) } else { -200.0 };
        b.extend_from_slice(&num(p.level_db).to_le_bytes());
        b.extend_from_slice(&num(p.onset_db).to_le_bytes());
        b.extend_from_slice(&p.flags.to_le_bytes());
    }
    b
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_page_messages() {
        let m: ClientMsg = serde_json::from_str(r#"{"type":"hello","version":1}"#).unwrap();
        assert!(matches!(m, ClientMsg::Hello { version: 1 }));
        let m: ClientMsg = serde_json::from_str(
            r#"{"type":"open","device":"X","channel":1,"bufferSize":null,"params":{"a4Hz":442,"gateDb":-40}}"#,
        )
        .unwrap();
        match m {
            ClientMsg::Open { device, channel, buffer_size, params, .. } => {
                assert_eq!(device, "X");
                assert_eq!(channel, 1);
                assert_eq!(buffer_size, None);
                assert_eq!(params.a4_hz, 442.0);
                assert_eq!(params.gate_db, -40.0);
                assert_eq!(params.onset_db, Params::default().onset_db);
            }
            other => panic!("{other:?}"),
        }
        let m: ClientMsg = serde_json::from_str(r#"{"type":"fake_pluck","midi":64}"#).unwrap();
        assert!(matches!(m, ClientMsg::FakePluck { voice: 0, .. }));
    }

    #[test]
    fn scope_frame_layout() {
        let pts = [ScopePoint { level_db: -12.0, onset_db: 7.5, flags: 1 }, ScopePoint::default()];
        let b = scope_frame(240, 1000, &pts);
        assert_eq!(b.len(), 16 + 24);
        assert_eq!(b[0], 2);
        assert_eq!(u16::from_le_bytes([b[2], b[3]]), 2);
        assert_eq!(u32::from_le_bytes(b[4..8].try_into().unwrap()), 240);
        assert_eq!(f64::from_le_bytes(b[8..16].try_into().unwrap()), 1000.0);
        assert_eq!(f32::from_le_bytes(b[16..20].try_into().unwrap()), -12.0);
        assert_eq!(f32::from_le_bytes(b[20..24].try_into().unwrap()), 7.5);
        assert_eq!(u32::from_le_bytes(b[24..28].try_into().unwrap()), 1);
    }

    #[test]
    fn meter_is_24_bytes() {
        let b = meter_frame(64, 2, 48000, 0.5, -6.0);
        assert_eq!(b.len(), 24);
        assert_eq!(u16::from_le_bytes([b[2], b[3]]), 64);
        assert_eq!(f64::from_le_bytes(b[8..16].try_into().unwrap()), 48000.0);
    }
}
