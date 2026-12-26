export interface Throttle<T> {
  push(value: T): void;
  cancel(): void;
}

/** Sends at most once per interval; a value pushed inside the interval replaces the pending one (latest wins). */
export function createThrottle<T>(send: (value: T) => void, intervalMs: number): Throttle<T> {
  let lastSent = -Infinity;
  let pending: { value: T } | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const fire = (): void => {
    timer = null;
    if (!pending) return;
    const { value } = pending;
    pending = null;
    lastSent = Date.now();
    send(value);
  };

  return {
    push(value) {
      pending = { value };
      if (timer) return;
      const wait = lastSent + intervalMs - Date.now();
      if (wait <= 0) fire();
      else timer = setTimeout(fire, wait);
    },
    cancel() {
      if (timer) clearTimeout(timer);
      timer = null;
      pending = null;
    },
  };
}
