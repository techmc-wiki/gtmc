import { readFileSync } from "node:fs"

import type { Pos } from "@gtmc/microtiming/wire"
import {
  BlockPos,
  computeCamera,
  createPonderResources,
  createScene,
  IDENTITY_VIEW,
  parseBlockState,
  type PonderResourcesJson,
  type PonderScene,
  type StructureTemplate,
} from "@gtmc/ponder"
import { describe, expect, test } from "vite-plus/test"

import type { NodeAction } from "./graph"
import { pickAction } from "./pick"

const resources = createPonderResources(
  JSON.parse(
    readFileSync(new URL("../../../public/ponder-assets/resources.json", import.meta.url), "utf8"),
  ) as PonderResourcesJson,
)

const template: StructureTemplate = {
  size: new BlockPos(4, 4, 4),
  blocks: [{ pos: new BlockPos(1, 1, 1), state: parseBlockState("minecraft:stone", resources) }],
  unknownBlocks: [],
  ignoredEntityCount: 0,
}

const scene: PonderScene = createScene(
  {
    schematic: "",
    program: (builder, util) => {
      builder.world().showIndependentSectionImmediately(util.select().everywhere())
    },
  },
  template,
  resources,
)
scene.begin()
scene.tick()

const WIDTH = 320
const HEIGHT = 180
const VIEWPORT = { width: WIDTH, height: HEIGHT }
const BOUNDS_MIN: Pos = [0, 0, 0]

function pixelOf(position: Pos): [number, number] {
  return computeCamera(scene, WIDTH, HEIGHT, 1).sceneToScreen(position)
}

function centerOf(at: Pos): Pos {
  return [at[0] + 0.5, at[1] + 0.5, at[2] + 0.5]
}

function action(at: Pos, overrides: Partial<NodeAction> = {}): NodeAction {
  return { action: "probe", branchId: "branch", to: "node", at, type: "button", ...overrides }
}

describe("pickAction", () => {
  test("picks the declared block at its projected position", () => {
    const probe = action([1, 1, 1])
    const [x, y] = pixelOf(centerOf(probe.at))

    const hit = pickAction(scene, VIEWPORT, x, y, [probe], BOUNDS_MIN, IDENTITY_VIEW)

    expect(hit?.action).toBe(probe)
    expect(hit?.half).toBe("lower")
  })

  test("returns null for empty space", () => {
    expect(
      pickAction(scene, VIEWPORT, 0, 0, [action([1, 1, 1])], BOUNDS_MIN, IDENTITY_VIEW),
    ).toBeNull()
  })

  test("returns the action nearest the camera when the boxes overlap on screen", () => {
    const first = action([1, 1, 1])
    const second = action([1, 1, 2])
    const camera = computeCamera(scene, WIDTH, HEIGHT, 1)
    const [dx, dy, dz] = camera.viewDir
    const firstCenter = centerOf(first.at)
    const secondCenter = centerOf(second.at)
    const firstDepth = dx * firstCenter[0] + dy * firstCenter[1] + dz * firstCenter[2]
    const secondDepth = dx * secondCenter[0] + dy * secondCenter[1] + dz * secondCenter[2]
    const [near, far] = firstDepth > secondDepth ? [first, second] : [second, first]

    // The midpoint between two adjacent projected centres lies inside both
    // unit-box silhouettes, so the ray crosses the two actions in depth order.
    const [firstX, firstY] = pixelOf(firstCenter)
    const [secondX, secondY] = pixelOf(secondCenter)
    const hit = pickAction(
      scene,
      VIEWPORT,
      (firstX + secondX) / 2,
      (firstY + secondY) / 2,
      [far, near],
      BOUNDS_MIN,
      IDENTITY_VIEW,
    )

    expect(hit?.action).toBe(near)
  })

  test("a door declared as the lower half is only picked there", () => {
    const door = action([1, 1, 1], { type: "door", half: "lower" })
    const [lowerX, lowerY] = pixelOf(centerOf(door.at))
    expect(
      pickAction(scene, VIEWPORT, lowerX, lowerY, [door], BOUNDS_MIN, IDENTITY_VIEW)?.half,
    ).toBe("lower")

    const [upperX, upperY] = pixelOf(centerOf([door.at[0], door.at[1] + 1, door.at[2]]))
    expect(
      pickAction(scene, VIEWPORT, upperX, upperY, [door], BOUNDS_MIN, IDENTITY_VIEW),
    ).toBeNull()
  })

  test("a door declared as the upper half is only picked there", () => {
    const door = action([1, 1, 1], { type: "door", half: "upper" })
    const [upperX, upperY] = pixelOf(centerOf([door.at[0], door.at[1] + 1, door.at[2]]))
    expect(
      pickAction(scene, VIEWPORT, upperX, upperY, [door], BOUNDS_MIN, IDENTITY_VIEW)?.half,
    ).toBe("upper")

    const [lowerX, lowerY] = pixelOf(centerOf(door.at))
    expect(
      pickAction(scene, VIEWPORT, lowerX, lowerY, [door], BOUNDS_MIN, IDENTITY_VIEW),
    ).toBeNull()
  })

  test("a whole door is picked from either half and reports which one", () => {
    const door = action([1, 1, 1], { type: "door" })
    const [lowerX, lowerY] = pixelOf(centerOf(door.at))
    const [upperX, upperY] = pixelOf(centerOf([door.at[0], door.at[1] + 1, door.at[2]]))

    expect(
      pickAction(scene, VIEWPORT, lowerX, lowerY, [door], BOUNDS_MIN, IDENTITY_VIEW)?.half,
    ).toBe("lower")
    expect(
      pickAction(scene, VIEWPORT, upperX, upperY, [door], BOUNDS_MIN, IDENTITY_VIEW)?.half,
    ).toBe("upper")
  })
})
