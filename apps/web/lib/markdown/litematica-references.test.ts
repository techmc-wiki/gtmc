import { collectLitematicaReferences } from "@gtmc/preprocess/markdown/litematica-references"
import { describe, expect, test } from "vite-plus/test"

describe("collectLitematicaReferences", () => {
  test("reads leaf directives", () => {
    const markdown = [
      '::litematica{url="data/farm.litematic"}',
      "",
      '::litematica{url="data/world.zip"}',
    ].join("\n")

    expect(collectLitematicaReferences(markdown)).toEqual(["data/farm.litematic", "data/world.zip"])
  })

  test("ignores directives inside fenced code samples", () => {
    const markdown = ["```markdown", '::litematica{url="data/farm.litematic"}', "```"].join("\n")

    expect(collectLitematicaReferences(markdown)).toEqual([])
  })

  test("ignores directives without a url attribute", () => {
    expect(collectLitematicaReferences("::litematica")).toEqual([])
  })
})
