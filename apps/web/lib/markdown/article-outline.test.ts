import { articleOutlineFromMarkdown } from "@gtmc/preprocess/markdown/article-outline"
import { describe, expect, test } from "vite-plus/test"

describe("articleOutlineFromMarkdown", () => {
  test("numbers headings the same way the article renders them", async () => {
    const outline = await articleOutlineFromMarkdown(
      "# Title\n\n## Intro\n\n### Detail\n\n## Next\n\n# Appendix\n",
    )

    expect(outline.map(({ label }) => label)).toEqual([
      "Title",
      "1 Intro",
      "1.1 Detail",
      "2 Next",
      "Appendix",
    ])
    expect(outline.map(({ level }) => level)).toEqual([1, 2, 3, 2, 1])
  })

  test("marks advanced headings and the sections they open", async () => {
    const outline = await articleOutlineFromMarkdown(
      "## Open\n\n## :advanced Deep\n\n### Nested\n\n## Back\n",
    )

    expect(outline.map(({ advanced }) => advanced)).toEqual([false, true, true, false])
  })

  test("slugs headings from their own text, not page chrome", async () => {
    const outline = await articleOutlineFromMarkdown(
      "# 总序\n\n## Using **bold** text\n\n## `code` and [link](https://example.com)\n",
    )

    expect(outline.map(({ id }) => id)).toEqual(["总序", "1-using-bold-text", "2-code-and-link"])
  })
})
