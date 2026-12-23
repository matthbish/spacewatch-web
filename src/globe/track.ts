/**
 * Decides which two computed moments a layer is drawn between. Working out thousands of orbits
 * every frame would be too slow, so a worker does it once per step and the graphics chip glides
 * each dot along the curve between the two.
 */
export interface Span<T> { from: T; to: T; /** 0 to 1 */ progress: number; seconds: number }

const MAX_WAITING = 3;

export class StateTrack<T> {
  private ready = new Map<number, T>();
  private waiting = new Set<number>();
  private last: { from: number; to: number } | null = null;

  constructor(private request: (time: number) => void, private release: (value: T) => void) {}

  receive(time: number, value: T) {
    this.waiting.delete(time);
    const old = this.ready.get(time);
    if (old !== undefined) this.release(old);
    this.ready.set(time, value);
  }

  at(now: number, step: number): Span<T> | null {
    const from = Math.floor(now / step) * step;
    const to = from + step;
    for (const time of [from, to, to + step]) {
      if (!this.ready.has(time) && !this.waiting.has(time) && this.waiting.size < MAX_WAITING) {
        this.waiting.add(time);
        this.request(time);
      }
    }
    if (this.ready.has(from) && this.ready.has(to)) {
      this.last = { from, to };
      for (const [time, value] of this.ready) {
        if (time !== from && time !== to && time !== to + step) { this.ready.delete(time); this.release(value); }
      }
    }
    // Until the next moment arrives, hold at the end of the last span rather than fly off its curve.
    if (!this.last) return null;
    const { from: a, to: b } = this.last;
    return { from: this.ready.get(a)!, to: this.ready.get(b)!, progress: Math.min(1, Math.max(0, (now - a) / (b - a))), seconds: (b - a) / 1000 };
  }

  clear() {
    for (const value of this.ready.values()) this.release(value);
    this.ready.clear();
    this.waiting.clear();
    this.last = null;
  }
}

/** Longer steps when time is sped up, so the worker is asked about once a second at most. */
export const stepFor = (speed: number) => Math.max(60, speed) * 1000;

/** The curve through two positions that also matches the velocity at each; mirrors the vertex shader. */
export function glide(a: Float32Array, b: Float32Array, at: number, s: number, seconds: number): [number, number, number] {
  const s2 = s * s;
  const s3 = s2 * s;
  const [h0, h1, h2, h3] = [2 * s3 - 3 * s2 + 1, (s3 - 2 * s2 + s) * seconds, -2 * s3 + 3 * s2, (s3 - s2) * seconds];
  const axis = (k: number) => h0 * a[at + k] + h1 * a[at + 3 + k] + h2 * b[at + k] + h3 * b[at + 3 + k];
  return [axis(0), axis(1), axis(2)];
}
