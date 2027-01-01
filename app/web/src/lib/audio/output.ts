// A silent output stream, held open while audio is on.
//
// Chrome closes its output some seconds after the last sound (a video paused in another
// tab) and opens a new one for the next. On an interface used for both input and output
// (seen on a Focusrite), an output opened while the input runs crackles; an input opened
// while the output runs doesn't. So this opens first, and keeps the output from closing.

/** Opening usually takes far less. Without an output to open, audio starts anyway. */
const OPEN_MS = 500;

let ctx: AudioContext | null = null;

/** Resolves once the output is running, or after OPEN_MS. Never fails: the input works without it. */
export async function holdOutput(): Promise<void> {
  releaseOutput();
  try {
    // Its own context: the detector's has no output, so a slow one can't hold it up.
    ctx = new AudioContext({ latencyHint: 'playback' });
    // Far below what any device can play, but not zero, which a browser may stop sending.
    const source = new ConstantSourceNode(ctx, { offset: 1e-8 });
    source.connect(ctx.destination);
    source.start();
    await Promise.race([ctx.resume(), new Promise((resolve) => setTimeout(resolve, OPEN_MS))]);
  } catch {
    // No output, or released while opening.
  }
}

export function releaseOutput() {
  void ctx?.close().catch(() => {});
  ctx = null;
}
