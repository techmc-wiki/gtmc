import { describe, expect, test } from "vite-plus/test"

import { createArticleLinkResolver } from "./article-links"

const resolve = createArticleLinkResolver("MicroTiming/初窥刻内时序.zh.md", {
  "micro-timing/tick-timing": {
    slug: "micro-timing/tick-timing",
    filePath: "MicroTiming/刻与刻间时序.zh.md",
    localizedFilePaths: { en: "MicroTiming/Ticks.en.md" },
  },
  "appendix/stack": {
    slug: "appendix/stack",
    filePath: "Appendix/栈.zh.md",
    localizedFilePaths: {},
  },
})

describe("Markdown article references", () => {
  test("resolves encoded source filenames without encoding the query or fragment again", () => {
    expect(resolve(`./${encodeURIComponent("刻与刻间时序")}.zh.md?q=a%20b#tick-1`)).toBe(
      "/articles/micro-timing/tick-timing?q=a%20b#tick-1",
    )
  })

  test("maps localized filenames and bare references across chapters to canonical slugs", () => {
    expect(resolve("Ticks.en.md")).toBe("/articles/micro-timing/tick-timing")
    expect(resolve("/MicroTiming/Ticks.en.md")).toBe("/articles/micro-timing/tick-timing")
    expect(resolve("01-刻与刻间时序.md#intro")).toBe("/articles/micro-timing/tick-timing#intro")
    expect(resolve("../Appendix/栈.md")).toBe("/articles/appendix/stack")
  })

  test.each([
    "#note",
    "?q=a",
    "/articles/preface",
    "https://example.org/guide.md",
    "mailto:x@example.org",
    "//example.org/page",
    "broken%2.md",
  ])("leaves %s alone", (href) => {
    expect(resolve(href)).toBe(href)
  })
})
