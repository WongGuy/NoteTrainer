// Replays a recording with many settings at once, one worker per spare core (4 at most).

import type { DetectorParams } from './params';
import type { Replayed } from './replay';
import type { ReplayDone, ReplayJob, ReplaySetup } from './replay.worker';

export class ReplayPool {
  private idle: Worker[] = [];
  private all: Worker[] = [];
  private queue: ReplayJob[] = [];
  private waiting = new Map<number, { resolve: (r: Replayed) => void; reject: (e: Error) => void }>();
  private ids = 0;

  constructor(setup: ReplaySetup) {
    const n = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));
    for (let i = 0; i < n; i++) {
      const w = new Worker(new URL('./replay.worker.ts', import.meta.url), { type: 'module' });
      w.onmessage = (e: MessageEvent<ReplayDone>) => {
        this.waiting.get(e.data.id)?.resolve(e.data.out);
        this.waiting.delete(e.data.id);
        this.idle.push(w);
        this.next();
      };
      w.onerror = (e) => this.fail(new Error(e.message));
      w.postMessage(setup);
      this.all.push(w);
      this.idle.push(w);
    }
  }

  run(params: DetectorParams): Promise<Replayed> {
    return new Promise((resolve, reject) => {
      const id = this.ids++;
      this.waiting.set(id, { resolve, reject });
      this.queue.push({ id, params });
      this.next();
    });
  }

  private next() {
    while (this.idle.length && this.queue.length) this.idle.pop()!.postMessage(this.queue.shift()!);
  }

  private fail(e: Error) {
    this.waiting.forEach((w) => w.reject(e));
    this.waiting.clear();
    this.close();
  }

  close() {
    this.all.forEach((w) => w.terminate());
    this.all = this.idle = [];
    this.queue = [];
  }
}
