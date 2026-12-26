import type { Logger } from '@tinta/shared';

type ListenerMap<E> = { [K in keyof E]: (...args: never[]) => void };

/** Minimal typed event emitter. A throwing listener is logged and never breaks the emitter or other listeners. */
export class Emitter<E extends ListenerMap<E>> {
  private readonly listeners = new Map<keyof E, Set<E[keyof E]>>();

  constructor(private readonly log: Logger) {}

  on<K extends keyof E>(event: K, listener: E[K]): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(listener);
    return () => {
      set.delete(listener);
    };
  }

  emit<K extends keyof E>(event: K, ...args: Parameters<E[K]>): void {
    const set = this.listeners.get(event);
    if (!set || set.size === 0) return;
    for (const listener of [...set]) {
      try {
        (listener as unknown as (...a: Parameters<E[K]>) => void)(...args);
      } catch (error) {
        this.log.error(`listener for "${String(event)}" threw`, error);
      }
    }
  }

  clear(): void {
    this.listeners.clear();
  }
}
