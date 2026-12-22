import { shouldSkipArticleFile } from "@gtmc/preprocess/articles/skip-flag"
import { describe, expect, it } from "vite-plus/test"

describe("shouldSkipArticleFile", () => {
  it("detects skipped article files", () => {
    expect(shouldSkipArticleFile("---\nslug: test\nskip: true\n---\nbody")).toBe(true)
    expect(shouldSkipArticleFile("\uFEFF---\nskip: yes\r\n---\r\nbody")).toBe(true)
  })

  it("keeps files without a true skip flag", () => {
    expect(shouldSkipArticleFile("---\nskip: false\n---\nbody")).toBe(false)
    expect(shouldSkipArticleFile("---\nskip: 'true'\n---\nbody")).toBe(false)
    expect(shouldSkipArticleFile("body with skip: true but no frontmatter")).toBe(false)
  })
})
