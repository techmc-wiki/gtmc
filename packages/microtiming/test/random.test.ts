import { expect, it } from "vite-plus/test"

import { CheckedRandom } from "../src/world/random"

it("matches Java's sequential draws from seed 42", () => {
  const random = new CheckedRandom(42n)
  // After the seed scramble, the first four LCG steps provide 31, 24, 26 and 27 bits.
  expect(random.nextInt(10)).toBe(0)
  expect(random.nextFloat()).toBe(0.054665207862854004)
  expect(random.nextDouble()).toBe(0.6832234717598454)
})

it("consumes draws for bound one and rejects signed-overflow candidates", () => {
  const random = new CheckedRandom(42n)
  // The first 31 bits are consumed even for bound 1. The next power-of-two draw is 0.
  // For bound 2^30+1, 1467211248 is rejected; 102948884 is accepted. Then the high bit is 0.
  expect(random.nextInt(1)).toBe(0)
  expect(random.nextInt(16)).toBe(0)
  expect(random.nextInt(1073741825)).toBe(102948884)
  expect(random.nextBoolean()).toBe(false)
})

it.each([42n, -123n])("preserves the stream across threshold draws from seed %s", (seed) => {
  const original = new CheckedRandom(seed)
  const compared = new CheckedRandom(seed)
  expect(compared.nextIntBelow(1, 0)).toBe(original.nextInt(1) < 0)
  expect(compared.nextIntBelow(16, 8)).toBe(original.nextInt(16) < 8)
  expect(compared.nextIntBelow(1073741825, 2 ** 29)).toBe(original.nextInt(1073741825) < 2 ** 29)
  for (const threshold of [0, 0.45, 1]) {
    expect(compared.nextFloatBelow(threshold)).toBe(original.nextFloat() < threshold)
    expect(compared.nextDoubleBelow(threshold)).toBe(original.nextDouble() < threshold)
    expect(compared.nextInt(1009)).toBe(original.nextInt(1009))
  }
})
