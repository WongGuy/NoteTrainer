//! A small plucked-string synthesizer (Karplus-Strong) used for tests, for the
//! helper's `--fake-device`, and to make test recordings for the browser.
//!
//! Each voice is one "string": plucking a voice again cuts its previous note,
//! while other voices keep ringing, like a real guitar. `pluck` and `next`
//! never allocate, so the fake device can call them from its audio callback.

/// Deterministic xorshift64* generator.
#[derive(Clone)]
pub struct Rng(u64);

impl Rng {
    pub fn new(seed: u64) -> Self {
        Self(seed.wrapping_mul(0x9E37_79B9_7F4A_7C15) | 1)
    }

    /// Uniform in [-1, 1).
    #[inline]
    pub fn next_f32(&mut self) -> f32 {
        let mut x = self.0;
        x ^= x >> 12;
        x ^= x << 25;
        x ^= x >> 27;
        self.0 = x;
        let r = x.wrapping_mul(0x2545_F491_4F6C_DD1D);
        ((r >> 40) as f32 / (1u64 << 24) as f32) * 2.0 - 1.0
    }
}

struct Voice {
    buf: Vec<f32>,
    w: usize,
    delay: f32,
    g: f32,
    active: bool,
    click: u32,
    click_amp: f32,
}

pub struct GuitarSynth {
    sr: f32,
    voices: Vec<Voice>,
    rng: Rng,
    /// Background white noise amplitude (linear, peak).
    pub noise_amp: f32,
    /// Seconds for a note to decay by 60 dB.
    pub t60_s: f32,
}

impl GuitarSynth {
    pub fn new(sample_rate: f32, voices: usize, seed: u64) -> Self {
        let len = (sample_rate / 20.0).ceil() as usize + 8;
        Self {
            sr: sample_rate,
            voices: (0..voices.max(1))
                .map(|_| Voice {
                    buf: vec![0.0; len],
                    w: 0,
                    delay: 100.0,
                    g: 0.0,
                    active: false,
                    click: 0,
                    click_amp: 0.0,
                })
                .collect(),
            rng: Rng::new(seed),
            noise_amp: 0.0,
            t60_s: 3.0,
        }
    }

    pub fn voices(&self) -> usize {
        self.voices.len()
    }

    /// Pluck `voice` at `freq_hz` with peak amplitude about `amp`.
    pub fn pluck(&mut self, voice: usize, freq_hz: f32, amp: f32) {
        let nv = self.voices.len();
        let sr = self.sr;
        let t60 = self.t60_s.max(0.05);
        let v = &mut self.voices[voice % nv];
        let len = v.buf.len();
        let delay = (sr / freq_hz.max(1.0) - 0.5).clamp(2.0, len as f32 - 3.0);
        v.delay = delay;
        v.buf.iter_mut().for_each(|s| *s = 0.0);
        // Excitation: low-passed noise filling one period behind the write head.
        let n = delay.ceil() as usize + 2;
        let mut lp = 0.0f32;
        let mut exc_peak = 1e-9f32;
        for k in (1..=n).rev() {
            let idx = (v.w + len - k) % len;
            let r = self.rng.next_f32();
            lp += 0.5 * (r - lp);
            v.buf[idx] = lp;
            exc_peak = exc_peak.max(lp.abs());
        }
        let scale = amp / exc_peak;
        for k in 1..=n {
            let idx = (v.w + len - k) % len;
            v.buf[idx] *= scale;
        }
        v.g = 10f32.powf(-3.0 / (t60 * freq_hz.max(1.0)));
        v.click = (0.002 * sr) as u32;
        v.click_amp = amp * 0.3;
        v.active = true;
    }

    /// Silence a voice (like muting a string).
    pub fn mute(&mut self, voice: usize) {
        let nv = self.voices.len();
        self.voices[voice % nv].active = false;
    }

    #[inline]
    pub fn next(&mut self) -> f32 {
        let mut out = if self.noise_amp > 0.0 { self.noise_amp * self.rng.next_f32() } else { 0.0 };
        for v in self.voices.iter_mut() {
            if !v.active {
                continue;
            }
            let len = v.buf.len();
            let read = |buf: &[f32], delay: f32| -> f32 {
                let pos = v.w as f32 + len as f32 - delay;
                let i0 = pos.floor();
                let fr = pos - i0;
                let i0 = i0 as usize;
                let a = buf[i0 % len];
                let b = buf[(i0 + 1) % len];
                a + (b - a) * fr
            };
            let a = read(&v.buf, v.delay);
            let b = read(&v.buf, v.delay + 1.0);
            let y = v.g * 0.5 * (a + b);
            v.buf[v.w] = y;
            v.w = (v.w + 1) % len;
            out += y;
            if v.click > 0 {
                out += v.click_amp * self.rng.next_f32();
                v.click -= 1;
            }
        }
        out
    }

    pub fn render(&mut self, out: &mut [f32]) {
        for s in out.iter_mut() {
            *s = self.next();
        }
    }
}
