//! Minimal WAV reader for tests and the `replay_wav` tool (PCM 16/24-bit, float 32-bit).

/// A decoded WAV file: sample rate, channel count and interleaved samples in -1..1.
pub struct Wav {
    pub sample_rate: f32,
    pub channels: usize,
    pub samples: Vec<f32>,
}

impl Wav {
    pub fn parse(b: &[u8]) -> Result<Wav, String> {
        if b.len() < 12 || &b[0..4] != b"RIFF" || &b[8..12] != b"WAVE" {
            return Err("not a WAV file".into());
        }
        let mut i = 12;
        let (mut ch, mut sr, mut bits, mut fmt) = (0usize, 0u32, 0u16, 0u16);
        while i + 8 <= b.len() {
            let id = &b[i..i + 4];
            let len = u32::from_le_bytes(b[i + 4..i + 8].try_into().unwrap()) as usize;
            let body = &b[i + 8..(i + 8 + len).min(b.len())];
            if id == b"fmt " && body.len() >= 16 {
                fmt = u16::from_le_bytes([body[0], body[1]]);
                ch = u16::from_le_bytes([body[2], body[3]]) as usize;
                sr = u32::from_le_bytes(body[4..8].try_into().unwrap());
                bits = u16::from_le_bytes([body[14], body[15]]);
                if fmt == 0xFFFE && body.len() >= 26 {
                    fmt = u16::from_le_bytes([body[24], body[25]]); // WAVE_FORMAT_EXTENSIBLE
                }
            } else if id == b"data" {
                let samples: Vec<f32> = match (fmt, bits) {
                    (1, 16) => body.chunks_exact(2).map(|c| i16::from_le_bytes([c[0], c[1]]) as f32 / 32768.0).collect(),
                    (1, 24) => body
                        .chunks_exact(3)
                        .map(|c| (i32::from_le_bytes([0, c[0], c[1], c[2]]) >> 8) as f32 / 8_388_608.0)
                        .collect(),
                    (3, 32) => body.chunks_exact(4).map(|c| f32::from_le_bytes(c.try_into().unwrap())).collect(),
                    _ => return Err(format!("unsupported WAV format {fmt}, {bits} bits")),
                };
                if ch == 0 || sr == 0 {
                    return Err("data before fmt chunk".into());
                }
                return Ok(Wav { sample_rate: sr as f32, channels: ch, samples });
            }
            i += 8 + len + (len & 1);
        }
        Err("no data chunk".into())
    }

    /// One channel as a mono signal.
    pub fn channel(&self, c: usize) -> Vec<f32> {
        let c = c.min(self.channels - 1);
        self.samples.chunks_exact(self.channels).map(|f| f[c]).collect()
    }
}
