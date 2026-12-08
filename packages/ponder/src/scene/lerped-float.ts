export type LerpMode = "linear" | "exp"

const SNAP_THRESHOLD = 1e-3

/**
 * A value that chases a target over time, with a previous value kept for
 * fractional-tick interpolation between simulation ticks.
 */
export class LerpedFloat {
  value: number
  prev: number
  target: number
  speed: number
  mode: LerpMode

  constructor(initial = 0) {
    this.value = this.prev = this.target = initial
    this.speed = 0
    this.mode = "linear"
  }

  setValue(value: number): this {
    this.prev = this.value
    this.value = value
    return this
  }

  startWithValue(value: number): this {
    this.prev = this.value = this.target = value
    return this
  }

  chase(target: number, speed: number, mode: LerpMode = "linear"): this {
    this.target = target
    this.speed = speed
    this.mode = mode
    return this
  }

  tickChaser(): void {
    this.prev = this.value

    const difference = this.target - this.value
    if (Math.abs(difference) < SNAP_THRESHOLD) {
      if (difference !== 0) this.value = this.target
      return
    }

    if (this.mode === "exp") {
      this.value += difference * this.speed
    } else {
      this.value += Math.sign(difference) * Math.min(this.speed, Math.abs(difference))
    }
  }

  settled(): boolean {
    return this.value === this.target
  }

  get(pt: number): number {
    return this.prev + (this.value - this.prev) * pt
  }

  getTarget(): number {
    return this.target
  }
}
