import type { Pos } from "@gtmc/microtiming/wire"
import { expect, it } from "vite-plus/test"

import { litematic } from "../../../../packages/microtiming/test/litematic"
import { projection, stackLabels } from "./scene"
import { openSimulation, targetAt } from "./simulation"

const lever = "minecraft:lever[face=floor,facing=north,powered=false]"
const stoneButton = "minecraft:stone_button[face=floor,facing=north,powered=false]"
const panel = litematic([
  {
    position: [-2, 0, 2],
    size: [-2, 2, 1],
    palette: ["minecraft:stone", lever, stoneButton],
    block: (x, y) => (y === 0 ? 0 : x + 1),
  },
])
const switchPos: Pos = [-3, 1, 2]
const buttonPos: Pos = [-2, 1, 2]

it("keeps negative-size geometry selectable when the sidecar or action target is invalid", () => {
  for (const config of [
    "{",
    JSON.stringify({
      mode: "live",
      bounds: { min: [-3, 0, 2], max: [-2, 1, 2] },
      actions: { wrong: { type: "lever", at: buttonPos } },
    }),
  ]) {
    const { scene, warning, live } = openSimulation(panel, config)
    expect(warning).toBeTruthy()
    expect(live).toBeUndefined()
    const view = projection(scene, 400, 400, 0, 0, 1, [0, 0], Infinity)
    expect(view.pick(116, 140)).toEqual(switchPos)
    expect(scene.at(switchPos)?.name).toBe("minecraft:lever")
    expect(scene.at(buttonPos)?.name).toBe("minecraft:stone_button")
    expect(view.pick(284, 60)).toBeUndefined()
  }
})

it("uses placed coordinates only in the engine and keeps the rest of the schematic static", () => {
  const config = JSON.stringify({
    defaultRoot: "cold",
    explore: {},
    bounds: { min: [-3, 0, 2], max: switchPos },
    placementOffset: [10, 63, -8],
    actions: { power: { type: "lever", at: switchPos } },
  })
  const { scene, live } = openSimulation(panel, config)
  if (!live) throw new Error("Expected graph sandbox")
  expect(live.actionAt(buttonPos)).toBeUndefined()
  const first = live.step(live.actionAt(switchPos))
  expect(first.click?.core.delta).toContainEqual({
    pos: [7, 64, -6],
    state: "minecraft:lever[face=floor,facing=north,powered=true]",
  })
  expect(scene.at(switchPos)?.state).toContain("powered=true")
  const events = live.events(1, true)
  expect(events).toContain("power")
  expect(events).toContain("(-3,1,2)")
  live.step(live.actionAt(switchPos))
  expect(live.events(1, true)).toBe(events)
  expect(scene.at(switchPos)?.state).toBe(lever)
  expect(live.session.frontier).toBe(2)
  live.reset()
  expect(scene.at(buttonPos)?.state).toBe(stoneButton)
})

it("presses an undeclared button, refuses repeats and shows its scheduled release on GT 20", () => {
  const { scene, live } = openSimulation(panel)
  if (!live) throw new Error("Expected standalone simulation")
  live.step(live.actionAt(buttonPos))
  expect(scene.at(buttonPos)?.state).toContain("powered=true")
  expect(live.actionAt(buttonPos)).toBeUndefined()
  for (let gt = 2; gt < 20; gt++) live.step()
  expect(scene.at(buttonPos)?.state).toContain("powered=true")
  const release = live.step()
  expect(release.frame.events.some((event) => event.kind === "tileTick.execute.begin")).toBe(true)
  expect(scene.at(buttonPos)?.state).toBe(stoneButton)
  expect(live.actionAt(buttonPos)?.type).toBe("button")
  live.step(live.actionAt(buttonPos))
  live.reset()
  expect(scene.at(buttonPos)?.state).toBe(stoneButton)
  expect(live.session.waiting).toBe(true)
})

it("says where unsupported blocks are, in schematic coordinates", () => {
  const blueprint = litematic([
    {
      position: [4, 0, 0],
      size: [2, 1, 1],
      palette: ["example:machine", "minecraft:lava[level=0]"],
      block: (x) => x,
    },
  ])
  const config = JSON.stringify({
    mode: "live",
    bounds: { min: [4, 0, 0], max: [5, 0, 0] },
    placementOffset: [10, 63, -8],
  })
  const { live, warning } = openSimulation(blueprint, config)
  expect(live).toBeUndefined()
  expect(warning).toMatch(/example:machine, minecraft:lava at \[4, 0, 0\], \[5, 0, 0\]$/)
})

const doorState = (half: string) =>
  `minecraft:oak_door[facing=north,half=${half},hinge=left,open=false,powered=false]`
const lower: Pos = [0, 1, 0]
const upper: Pos = [0, 2, 0]
function openDoor(action: { at: Pos; half?: "lower" | "upper" }) {
  const bytes = litematic([
    {
      position: [0, 0, 0],
      size: [1, 3, 1],
      palette: ["minecraft:stone", doorState("lower"), doorState("upper")],
      block: (_x, y) => y,
    },
  ])
  const { scene, live } = openSimulation(
    bytes,
    JSON.stringify({
      mode: "live",
      bounds: { min: [0, 0, 0], max: upper },
      placementOffset: [4, 64, -11],
      actions: { open: { type: "door", ...action } },
    }),
  )
  if (!live) throw new Error("Expected door simulation")
  return { scene, live }
}

it("uses a door from either half when the action declares none, whichever half it names", () => {
  for (const at of [lower, upper]) {
    const { scene, live } = openDoor({ at })
    for (const [pos, half, open] of [
      [lower, "lower", true],
      [upper, "upper", false],
    ] as const) {
      const input = live.actionAt(pos)
      expect(input).toMatchObject({ id: "open", half, at: [4, 64 + pos[1], -11] })
      live.step(input)
      expect(scene.at(lower)?.state).toContain(`open=${open}`)
      expect(scene.at(upper)?.state).toContain(`open=${open}`)
    }
  }
})

it("uses a door only from its declared half", () => {
  const { live } = openDoor({ at: lower, half: "upper" })
  expect(live.actionAt(lower)).toBeUndefined()
  expect(live.actionAt(upper)).toMatchObject({ id: "open", half: "upper" })
})

it("picks exposed faces rather than empty parts of a control cell after pan, zoom and rotation", () => {
  const bytes = litematic([
    {
      position: [3, 2, 5],
      size: [1, 1, -2],
      palette: ["minecraft:stone", "minecraft:stone_button[face=wall,facing=south,powered=false]"],
      block: (_x, _y, z) => z,
    },
  ])
  const { scene } = openSimulation(bytes)
  const front = projection(scene, 200, 200, 0, 0, 1.25, [15, 10], Infinity)
  expect(front.pick(115, 110)).toEqual([3, 2, 5])
  expect(front.pick(75, 110)).toEqual([3, 2, 4])
  const back = projection(scene, 200, 200, Math.PI, 0, 1.25, [15, 10], Infinity)
  expect(back.pick(115, 110)).toEqual([3, 2, 4])
})

it("keeps the scale while rotating", () => {
  const row = litematic([
    { position: [0, 0, 0], size: [1, 1, 8], palette: ["minecraft:stone"], block: () => 0 },
  ])
  const { scene } = openSimulation(row)
  const width = (yaw: number) => {
    const { pick } = projection(scene, 400, 400, yaw, 0, 1, [0, 0], Infinity)
    return Array.from({ length: 1200 }, (_, x) => pick(x - 400, 200)).filter(Boolean).length
  }
  const end = width(0)
  expect(end).toBeGreaterThan(20)
  expect(Math.abs(width(Math.PI / 2) - end * 8)).toBeLessThan(10)
})

it("reveals a previously enclosed cell when cutting through a solid region", () => {
  const bytes = litematic([
    {
      position: [-1, -1, -1],
      size: [3, 3, 3],
      palette: ["minecraft:stone"],
      block: () => 0,
    },
  ])
  const { scene } = openSimulation(bytes)
  const top = projection(scene, 300, 300, 0, 1.5, 1, [0, 0], Infinity)
  expect(top.pick(150, 150)).toEqual([0, 1, 0])
  const cut = projection(scene, 300, 300, 0, 1.5, 1, [0, 0], 0)
  expect(cut.pick(150, 150)).toEqual([0, 0, 0])
})

it("removes a piston head created outside the blueprint region on reset", () => {
  const bytes = litematic([
    {
      position: [0, 0, 0],
      size: [2, 2, 1],
      palette: [
        "minecraft:stone",
        "minecraft:air",
        lever,
        "minecraft:piston[extended=false,facing=east]",
      ],
      block: (x, y) => x + 2 * y,
    },
  ])
  const { scene, live } = openSimulation(
    bytes,
    JSON.stringify({
      mode: "live",
      bounds: { min: [-1, 0, -1], max: [3, 2, 1] },
      placementOffset: [4, 64, -11],
    }),
  )
  if (!live) throw new Error("Expected piston simulation")
  live.step(live.actionAt([0, 1, 0]))
  for (let gt = 2; gt <= 4; gt++) live.step()
  expect(scene.at([2, 1, 0])?.name).toBe("minecraft:piston_head")
  live.reset()
  expect(scene.at([2, 1, 0])).toBeUndefined()
  expect(scene.at([1, 1, 0])?.state).toContain("extended=false")
})

const label = (x: number, y: number) => ({ x, y, width: 60, height: 20, left: 0, top: 0 })

it("keeps labels of neighboring blocks apart and inside the top edge", () => {
  const labels = [label(100, 50), label(100, 50), label(100, 50), label(110, 48), label(5, 10)]
  stackLabels(labels, 200, 0)
  for (const [i, a] of labels.entries()) {
    expect(a.left).toBeGreaterThanOrEqual(0)
    expect(a.top).toBeGreaterThanOrEqual(0)
    for (const b of labels.slice(i + 1)) {
      const apart = Math.abs(a.left - b.left) >= a.width || Math.abs(a.top - b.top) >= a.height
      expect(apart, JSON.stringify([a, b])).toBe(true)
    }
  }
})

it("offers interactive blocks in file coordinates, or says why not", () => {
  const door = "facing=north,hinge=left,open=false,powered=false"
  const schematic = litematic([
    {
      position: [0, 0, 0],
      size: [4, 3, 1],
      palette: [
        "minecraft:stone",
        `minecraft:oak_door[half=lower,${door}]`,
        `minecraft:oak_door[half=upper,${door}]`,
        `minecraft:iron_door[half=lower,${door}]`,
        `minecraft:iron_door[half=upper,${door}]`,
        "minecraft:stone_button[face=floor,facing=north,powered=true]",
        "minecraft:lever[face=floor,facing=north,powered=false]",
        "minecraft:air",
      ],
      block: (x, y) => (y === 0 ? 0 : x < 2 ? 2 * x + y : y === 2 ? 7 : x + 3),
    },
  ])
  const simulation = openSimulation(
    schematic,
    JSON.stringify({
      mode: "live",
      placementOffset: [10, 64, -8],
      bounds: { min: [0, 0, 0], max: [2, 2, 0] },
    }),
  )
  expect(simulation.live).toBeDefined()
  const oak = { type: "door", at: [0, 1, 0] }
  expect(targetAt(simulation, [0, 1, 0])).toEqual(oak)
  expect(targetAt(simulation, [0, 2, 0]), "upper half").toEqual(oak)
  expect(targetAt(simulation, [1, 1, 0]), "iron door").toMatch(/redstone/)
  expect(targetAt(simulation, [2, 1, 0]), "pressed button").toEqual({
    type: "button",
    at: [2, 1, 0],
  })
  expect(targetAt(simulation, [3, 1, 0]), "outside the bounds").toMatch(/outside/)
  expect(targetAt(simulation, [0, 0, 0]), "stone").toMatch(/not interactive/)

  const rejected = openSimulation(schematic, "{")
  expect(rejected.live).toBeUndefined()
  expect(targetAt(rejected, [0, 2, 0]), "upper half").toEqual(oak)
  expect(targetAt(rejected, [3, 1, 0])).toEqual({ type: "lever", at: [3, 1, 0] })
  expect(targetAt(rejected, [0, 0, 0]), "stone").toMatch(/not interactive/)
})
