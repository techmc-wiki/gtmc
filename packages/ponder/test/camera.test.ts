import { readFileSync } from "node:fs"

import {
  BlockPos,
  computeCamera,
  createPonderResources,
  createScene,
  type PonderResourcesJson,
  type SceneCamera,
  type StructureTemplate,
} from "@gtmc/ponder"
import { describe, expect, test } from "vite-plus/test"

const resources = createPonderResources(
  JSON.parse(
    readFileSync(new URL("./fixtures/mini-resources.json", import.meta.url), "utf-8"),
  ) as PonderResourcesJson,
)

const WIDTH = 800
const HEIGHT = 600

const template: StructureTemplate = {
  size: new BlockPos(5, 1, 5),
  blocks: [],
  unknownBlocks: [],
  ignoredEntityCount: 0,
}

const scene = createScene({ schematic: "./empty.nbt", program: () => {} }, template, resources)
const camera: SceneCamera = computeCamera(scene, WIDTH, HEIGHT, 0)

describe("computeCamera", () => {
  test("the middle of the base plate maps to the viewport center", () => {
    const [x, y] = camera.sceneToScreen([2.5, 1, 2.5])

    expect(x).toBeCloseTo(WIDTH / 2, 6)
    expect(y).toBeCloseTo(HEIGHT / 2, 6)
  })

  test("moving one block up moves the projected point up the screen", () => {
    const base = camera.sceneToScreen([2.5, 1, 2.5])[1]
    const raised = camera.sceneToScreen([2.5, 2, 2.5])[1]

    expect(raised).toBeLessThan(base)
  })
})
