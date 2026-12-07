/** Deterministic mulberry32 bit generator, in [0, 1). */
export function mulberry32(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let bits = Math.imul(seed ^ (seed >>> 15), seed | 1)
    bits ^= bits + Math.imul(bits ^ (bits >>> 7), bits | 61)
    return ((bits ^ (bits >>> 14)) >>> 0) / 0x100000000
  }
}

/**
 * Scene-local random source.
 *
 * Scenes re-seed it to a fixed value in `begin()`, so replays and seeks are
 * deterministic even though particles, bob offsets and model variants use
 * randomness.
 */
export class SceneRandom {
  private nextValue: () => number

  constructor(seed = 1) {
    this.nextValue = mulberry32(seed)
  }

  reseed(seed = 1): void {
    this.nextValue = mulberry32(seed)
  }

  next(): number {
    return this.nextValue()
  }
}
