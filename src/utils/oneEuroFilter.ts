/**
 * Low-latency adaptive One-Euro Filter (Casiez et al., 2012).
 * Eliminates jitter when holding still while staying ultra-responsive during fast motion.
 */
class LowPassFilter {
  private y: number | null = null;
  private s: number | null = null;

  filter(value: number, alpha: number): number {
    if (this.s === null) {
      this.s = value;
    } else {
      this.s = alpha * value + (1.0 - alpha) * this.s;
    }
    this.y = value;
    return this.s;
  }

  lastRawValue(): number {
    return this.y ?? 0;
  }

  hasLast(): boolean {
    return this.y !== null;
  }

  reset(): void {
    this.y = null;
    this.s = null;
  }
}

export class OneEuroFilter {
  private minCutoff: number;
  private beta: number;
  private dCutoff: number;
  private xFilter = new LowPassFilter();
  private dxFilter = new LowPassFilter();
  private lastTime: number | null = null;

  /**
   * @param minCutoff Lower values reduce slow jitter (default ~1.4 Hz)
   * @param beta Higher values reduce lag during fast movements (default ~0.65)
   * @param dCutoff Cutoff frequency for derivative estimation (default 1.0 Hz)
   */
  constructor(minCutoff = 1.4, beta = 0.65, dCutoff = 1.0) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
  }

  private alpha(cutoff: number, dt: number): number {
    const tau = 1.0 / (2.0 * Math.PI * cutoff);
    return 1.0 / (1.0 + tau / Math.max(dt, 1e-4));
  }

  filter(value: number, timestampSec: number): number {
    if (this.lastTime === null) {
      this.lastTime = timestampSec;
      return this.xFilter.filter(value, 1.0);
    }

    const dt = Math.max(timestampSec - this.lastTime, 1e-4);
    this.lastTime = timestampSec;

    const prevX = this.xFilter.hasLast() ? this.xFilter.lastRawValue() : value;
    const dx = (value - prevX) / dt;
    const edx = this.dxFilter.filter(dx, this.alpha(this.dCutoff, dt));

    const cutoff = this.minCutoff + this.beta * Math.abs(edx);
    return this.xFilter.filter(value, this.alpha(cutoff, dt));
  }

  reset(): void {
    this.xFilter.reset();
    this.dxFilter.reset();
    this.lastTime = null;
  }
}

export class OneEuroVec5 {
  readonly x: OneEuroFilter;
  readonly y: OneEuroFilter;
  readonly z: OneEuroFilter;
  readonly roll: OneEuroFilter;
  readonly pitch: OneEuroFilter;

  constructor() {
    // Tuned for snappy hand tracking: steady when still, instant on fast swipes
    this.x = new OneEuroFilter(1.2, 0.9, 1.0);
    this.y = new OneEuroFilter(1.2, 0.9, 1.0);
    this.z = new OneEuroFilter(0.9, 0.5, 1.0);
    this.roll = new OneEuroFilter(1.1, 0.45, 1.0);
    this.pitch = new OneEuroFilter(1.1, 0.45, 1.0);
  }

  reset(): void {
    this.x.reset();
    this.y.reset();
    this.z.reset();
    this.roll.reset();
    this.pitch.reset();
  }
}
