import type { JavaRandom } from "../rules/registry"
import type { PickSite, Pos } from "../wire"
import { CheckedRandom } from "../world/random"
import type { Randomness } from "../world/world"

export type DrawPhase = "entry" | "step" | "randomTicks"

const PHASE = { entry: 0n, step: 1n, randomTicks: 2n } satisfies Record<DrawPhase, bigint>

/** Live draws depend only on the seed, tick, phase and draw index. */
export class TickRandomness implements Randomness {
  private readonly seed: bigint
  private frameSeed = 0n
  private draw = 0n

  constructor(seed: number) {
    this.seed = BigInt(seed)
  }

  begin(tick: number, phase: DrawPhase): void {
    this.frameSeed = this.seed + (BigInt(tick) * 3n + PHASE[phase]) * 0x9e3779b97f4a7c15n
    this.draw = 0n
  }

  stream(): JavaRandom {
    // SplitMix64 finalizer; CheckedRandom retains the low 48 bits of the mixed seed.
    let bits = BigInt.asUintN(64, this.frameSeed + this.draw++)
    bits = BigInt.asUintN(64, (bits ^ (bits >> 30n)) * 0xbf58476d1ce4e5b9n)
    bits = BigInt.asUintN(64, (bits ^ (bits >> 27n)) * 0x94d049bb133111ebn)
    return new CheckedRandom(bits ^ (bits >> 31n))
  }

  pick(_site: PickSite, _pos: Pos, weights: readonly number[]): number {
    const draw = this.stream().nextDouble()
    let cumulative = 0
    for (const [outcome, weight] of weights.entries()) {
      cumulative += weight
      if (draw < cumulative) return outcome
    }
    // Floating-point weights can add up to just below one.
    return weights.length - 1
  }

  sample() {
    return Object.assign(this.stream(), { sample: 0, samples: 1 })
  }
}
