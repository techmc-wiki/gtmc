import type { JavaRandom } from "../rules/registry"

const MULTIPLIER = 0x5deece66dn
const MASK = (1n << 48n) - 1n

export class CheckedRandom implements JavaRandom {
  private seed: bigint

  constructor(seed: bigint) {
    this.seed = (seed ^ MULTIPLIER) & MASK
  }

  private next(bits: bigint): number {
    this.seed = (this.seed * MULTIPLIER + 11n) & MASK
    return Number(this.seed >> (48n - bits))
  }

  nextInt(bound: number): number {
    if (bound <= 0) throw new RangeError("Bound must be positive")
    if ((bound & (bound - 1)) === 0) {
      return Math.floor((this.next(31n) / 2 ** 31) * bound)
    }
    for (;;) {
      const bits = this.next(31n)
      const value = bits % bound
      // Java repeats when this sum overflows a signed int.
      if (bits - value + (bound - 1) < 2 ** 31) return value
    }
  }

  nextFloat(): number {
    return this.next(24n) / 2 ** 24
  }

  nextDouble(): number {
    return (this.next(26n) * 2 ** 27 + this.next(27n)) / 2 ** 53
  }

  nextBoolean(): boolean {
    return this.next(1n) !== 0
  }

  nextIntBelow(bound: number, below: number): boolean {
    return this.nextInt(bound) < below
  }

  nextFloatBelow(p: number): boolean {
    return this.nextFloat() < p
  }

  nextDoubleBelow(p: number): boolean {
    return this.nextDouble() < p
  }
}
