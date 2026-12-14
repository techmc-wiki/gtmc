import { collectPonderReferences } from "@gtmc/preprocess/markdown/ponder-references"
import { describe, expect, test } from "vite-plus/test"

describe("collectPonderReferences", () => {
  test("reads leaf directives", () => {
    const markdown = ['::ponder{src="A/b.ponder.ts"}', "", '::ponder{src="A/c.ponder.js"}'].join(
      "\n",
    )

    expect(collectPonderReferences(markdown)).toEqual(["A/b.ponder.ts", "A/c.ponder.js"])
  })

  test("ignores directives inside fenced code samples", () => {
    const markdown = ["```markdown", '::ponder{src="A/b.ponder.ts"}', "```"].join("\n")

    expect(collectPonderReferences(markdown)).toEqual([])
  })

  test("ignores directives without a src attribute", () => {
    expect(collectPonderReferences("::ponder")).toEqual([])
  })
})
