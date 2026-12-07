import { readFileSync } from "node:fs"

import { createPonderResources, type PonderResourcesJson, readStructure } from "@gtmc/ponder"
import { describe, expect, test } from "vite-plus/test"

const resources = createPonderResources(
  JSON.parse(
    readFileSync(new URL("./fixtures/mini-resources.json", import.meta.url), "utf-8"),
  ) as PonderResourcesJson,
)

const bytes = readFileSync(new URL("./fixtures/scene_1.nbt", import.meta.url))

describe("readStructure", () => {
  const template = readStructure(bytes, resources)

  test("reads the structure size", () => {
    expect([template.size.x, template.size.y, template.size.z]).toEqual([6, 5, 6])
  })

  test("keeps every placed block and drops air", () => {
    expect(template.blocks).toHaveLength(46)
    expect(template.blocks.every((block) => block.state.name !== "minecraft:air")).toBe(true)
  })

  test("parses vanilla palette entries as known blocks", () => {
    expect(
      template.blocks.some((block) => block.state.name === "minecraft:red_stained_glass"),
    ).toBe(true)
    expect(template.unknownBlocks).toEqual([])
  })
})
