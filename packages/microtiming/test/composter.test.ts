import { expect, it } from "vite-plus/test"

import { coldWorld } from "../src/import/cold"
import { decodeLitematic } from "../src/import/litematic"
import { createRuleset, StateTable } from "../src/rules"
import type { Pos } from "../src/wire"
import { type Randomness, World } from "../src/world/world"
import { blueprintOf, BOUNDS } from "./helpers"

const COMPOSTER: Pos = [5, 65, 5]
const INPUT: Pos = [5, 66, 5]
const OUTPUT: Pos = [5, 64, 5]
const HOPPER = "minecraft:hopper[enabled=true,facing=down]"

function planted(level: number, outcome: number) {
  const ruleset = createRuleset()
  const cold = coldWorld(
    { ruleset, states: new StateTable(ruleset), bounds: BOUNDS, placementOffset: [0, 0, 0] },
    decodeLitematic(
      blueprintOf(
        [
          [INPUT, HOPPER],
          [COMPOSTER, `minecraft:composter[level=${level}]`],
          [OUTPUT, HOPPER],
        ],
        [
          [INPUT, { Items: [{ Slot: 0, Count: 1, id: "minecraft:wheat_seeds" }] }],
          [OUTPUT, {}],
        ],
      ),
    ),
  )
  const randomness: Randomness = {
    pick: () => outcome,
    sample() {
      throw new Error("composting does not open a random stream")
    },
  }
  return World.restore(cold.ctx, { ...cold.record(), tickerActive: [INPUT, OUTPUT] }, randomness)
}

it.each([
  [0, 0, 1],
  [1, 0, 1],
  [1, 1, 2],
])("composts at level %i with outcome %i", (level, outcome, next) => {
  const world = planted(level, outcome)
  const frame = world.step()
  // ComposterBlock.java:94,282–296,359–380: 0.3F; level 0 succeeds without RNG; failure consumes too.
  const chance = Math.fround(0.3)
  expect(frame.events.filter((e) => e.kind === "random.pick")).toMatchObject(
    level === 0
      ? []
      : [{ targetPos: COMPOSTER, site: "composter", outcome, weights: [1 - chance, chance] }],
  )
  expect(world.states.prop(world.getState(COMPOSTER), "level")).toBe(String(next))
  expect(world.getInventory(INPUT)?.[0]).toBeNull()
})

it("queues one maturity tick and empties before giving bone meal to the hopper below", () => {
  const world = planted(6, 1)
  const fill = world.step()
  // ComposterBlock.java:222–225,282–305: onBlockAdded queues it, then explicit enqueue deduplicates.
  expect(
    fill.events.filter((e) => e.kind === "tileTick.enqueue" || e.kind === "tileTick.duplicate"),
  ).toMatchObject([
    { kind: "tileTick.enqueue", item: { pos: COMPOSTER, triggerTick: 21, priority: 0 } },
    { kind: "tileTick.duplicate", item: { pos: COMPOSTER, triggerTick: 21, priority: 0 } },
  ])
  for (let tick = 2; tick <= 20; tick++) world.step()
  expect(world.states.prop(world.getState(COMPOSTER), "level")).toBe("7")
  expect(world.getInventory(OUTPUT)?.[0]).toBeNull()

  // ComposterBlock.java:404–441 and SimpleInventory.java:61–68: removing the output empties first.
  const ripe = world.step()
  expect(
    ripe.events.flatMap((e) => {
      if (e.kind === "world.write") return [[e.phase, e.flags, e.after.state]]
      if (e.kind === "world.inventory") return [[e.phase, e.slot, e.after?.id ?? null]]
      return []
    }),
  ).toEqual([
    ["blockTicks.run", 3, "minecraft:composter[level=8]"],
    ["blockEntities", 3, "minecraft:composter[level=0]"],
    ["blockEntities", 0, "minecraft:bone_meal"],
  ])
})
