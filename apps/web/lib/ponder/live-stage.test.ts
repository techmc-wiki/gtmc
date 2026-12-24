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

test("a preview keeps and draws every cell the renderer does not know", async () => {
  const { storyBoards, templates } = await previewStageSource("a", { cells, bounds }).load(
    resources,
    "en",
  )
  const template = templates[0]!
  expect(template.blocks.map(({ pos }) => [pos.x - 3, pos.y - 60, pos.z + 4])).toEqual(
    cells.map(({ pos }) => pos),
  )
  expect(template.blocks.slice(-2).map(({ state }) => state.name)).toEqual([
    "minecraft:lava",
    "minecraft:stone",
  ])

  const scene = createScene(storyBoards[0]!, template, resources)
  scene.begin()
  scene.tick()
  const section = scene.elements.find(
    (element): element is WorldSectionElement =>
      element instanceof WorldSectionElement && element !== scene.baseSection,
  )!
  expect(section.selection.size).toBe(cells.length)
  const mesh = buildSectionMesh(scene.level, section.selection, resources)
  expect(mesh.warnings).toEqual([])
  // Six whole faces for each of the four unknown blocks and the stone.
  expect(mesh.opaque.quadCount).toBeGreaterThanOrEqual(5 * 6)
})

test.each(UNKNOWN)("a published scene still rejects %s", async (state) => {
  const pos: Pos = [0, 0, 0]
  const source = liveStageSource("a", [{ pos, state }], { min: pos, max: pos })
  await expect(source.load(resources, "en")).rejects.toThrow()
})
