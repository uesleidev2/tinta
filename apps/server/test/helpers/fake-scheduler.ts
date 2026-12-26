import type { Scheduler } from '../../src/rooms.js';

interface Task {
  at: number;
  seq: number;
  run: () => void;
}

/** Deterministic Scheduler: time only moves through advance(). */
export class FakeScheduler implements Scheduler {
  private time = 1_000_000;
  private seq = 0;
  private tasks: Task[] = [];

  now = (): number => this.time;

  schedule(ms: number, run: () => void): () => void {
    const task: Task = { at: this.time + ms, seq: this.seq++, run };
    this.tasks.push(task);
    return () => {
      this.tasks = this.tasks.filter((t) => t !== task);
    };
  }

  advance(ms: number): void {
    const target = this.time + ms;
    for (;;) {
      const next = this.tasks.filter((t) => t.at <= target).sort((a, b) => a.at - b.at || a.seq - b.seq)[0];
      if (!next) break;
      this.tasks = this.tasks.filter((t) => t !== next);
      this.time = next.at;
      next.run();
    }
    this.time = target;
  }

  get pending(): number {
    return this.tasks.length;
  }
}
