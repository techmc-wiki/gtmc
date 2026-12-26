import { readFileSync } from "node:fs"

import type { Change, Pos } from "@gtmc/microtiming/wire"
import {
  buildSectionMesh,
  createPonderResources,
  createScene,
  type PonderResourcesJson,
  WorldSectionElement,
} from "@gtmc/ponder"
import { expect, test } from "vite-plus/test"

import { liveStageSource, previewStageSource } from "./live-stage"

const resources = createPonderResources(
  JSON.parse(
    readFileSync(new URL("../../public/ponder-assets/resources.json", import.meta.url), "utf8"),
  ) as PonderResourcesJson,
)

const UNKNOWN = [
  "minecraft:block_from_a_later_version[mode=on]",
  "example:machine[mode=on]",
  "minecraft:lever[face=sideways]",
  "minecraft:stone[polished=true]",
]
// The last cell is far enough away that listing the space between would run out of memory.
const cells: Change[] = [
  ...UNKNOWN.map((state, i): Change => ({ pos: [-3 + i * 2, -60, 4], state })),
  { pos: [5, -60, 4], state: "minecraft:lava[level=0]" },
  { pos: [1_000_000, 0, 1_000_000], state: "minecraft:stone" },
]
const bounds: { min: Pos; max: Pos } = { min: [-3, -60, 4], max: [1_000_000, 0, 1_000_000] }

/** What a preview shows after its first tick. */
async function previewed(shown: Change[], box: { min: Pos; max: Pos }) {
  const { storyBoards, templates } = await previewStageSource("a", {
    cells: shown,
    bounds: box,
  }).load(resources, "en")
  const template = templates[0]!
  const scene = createScene(storyBoards[0]!, template, resources)
  scene.begin()
  scene.tick()
  const sections = scene.elements.filter(
    (element): element is WorldSectionElement =>
      element instanceof WorldSectionElement && element !== scene.baseSection,
  )
  const meshes = sections.map(({ selection, neighbours }) =>
    buildSectionMesh(scene.level, selection, resources, neighbours),
  )
  return { template, sections, meshes }
}

test("a preview keeps and draws every cell the renderer does not know", async () => {
  const { template, sections, meshes } = await previewed(cells, bounds)
  expect(template.blocks.map(({ pos }) => [pos.x - 3, pos.y - 60, pos.z + 4])).toEqual(
    cells.map(({ pos }) => pos),
  )
  expect(template.blocks.slice(-2).map(({ state }) => state.name)).toEqual([
    "minecraft:lava",
    "minecraft:stone",
  ])
  expect(sections.reduce((sum, { selection }) => sum + selection.size, 0)).toBe(cells.length)
  expect(meshes.flatMap(({ warnings }) => warnings)).toEqual([])
  // Six whole faces for each of the four unknown blocks and the stone.
  const quads = meshes.reduce((sum, { opaque }) => sum + opaque.quadCount, 0)
  expect(quads).toBeGreaterThanOrEqual(5 * 6)
})

test("a preview splits a large schematic without drawing faces between the parts", async () => {
  const glass = Array.from({ length: 40 }, (_, x): Change => ({
    pos: [x, 0, 0],
    state: "minecraft:glass",
  }))
  const { sections, meshes } = await previewed(glass, { min: [0, 0, 0], max: [39, 0, 0] })
  expect(sections.map(({ selection }) => selection.size)).toEqual([16, 16, 8])
  const quads = meshes.reduce(
    (sum, { opaque, translucent }) => sum + opaque.quadCount + translucent.quadCount,
    0,
  )
  expect(quads).toBe(40 * 4 + 2)
})

test.each(UNKNOWN)("a published scene still rejects %s", async (state) => {
  const pos: Pos = [0, 0, 0]
  const source = liveStageSource("a", [{ pos, state }], { min: pos, max: pos })
  await expect(source.load(resources, "en")).rejects.toThrow()
})
