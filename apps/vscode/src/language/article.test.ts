import { describe, expect, it, vi } from "vite-plus/test"

import { analyzeArticle } from "./article"
import { complete, insertPath } from "./completions"

// Only the extension host provides this module. The installed package has types alone.
vi.mock("vscode", () => ({
  l10n: {
    t: (message: string, ...args: unknown[]) =>
      message.replaceAll(/\{(\d+)\}/g, (_, index) => String(args[Number(index)])),
  },
}))

const header = "---\nslug: redstone\ntitle: 红石\nindex: 2\n---\n"
const article = "Mechanics/Redstone.zh.md"

describe("GTMC Markdown diagnostics", () => {
  it("leaves unrelated Markdown and explicitly skipped repository files alone", () => {
    const example = "```java title=Example.java\n```\n\n:other[Example]"
    expect(analyzeArticle("README.md", `---\ntitle: Readme\n---\n${example}`)).toBeUndefined()
    expect(analyzeArticle("Guide.zh.md", `---\nskip: true\n---\n${example}`, true)).toBeUndefined()
    expect(analyzeArticle("docs/guide.en.md", example)).toBeUndefined()
  })

  it("checks the directives of a draft but not its metadata", () => {
    const { issues } = analyzeArticle("_Drafts/Farm.md", "Outside a heading :advanced", true)!
    expect(issues.map(({ code }) => code)).toEqual(["directive"])
  })

  it("distinguishes chapter metadata, nested empty slugs, and inherited translation fields", () => {
    const chapter = '---\nslug: ""\nchapter-title: Rails\nintro-title: null\n---\n'
    expect(analyzeArticle("A/B/README.zh.md", chapter, true)?.issues).toEqual([])
    const [slug] = analyzeArticle("A/README.zh.md", chapter, true)!.issues
    expect(chapter.slice(slug.start, slug.end)).toBe("slug")
    const translation =
      "---\ntranslates: ./README.zh.md\nchapter-title: Rails\nappendix: true\n---\n"
    const { issues } = analyzeArticle("A/README.en.md", translation, true)!
    expect(issues.map(({ start, end }) => translation.slice(start, end))).toEqual(["appendix"])
  })

  it("highlights malformed YAML at its source, not the beginning of the Markdown body", () => {
    const source = "---\r\nslug: valid\r\nslug: duplicate\r\ntitle: Example\r\n---\r\n"
    const [issue] = analyzeArticle(article, source, true)!.issues
    expect(issue.code).toBe("yaml")
    expect(issue.start).toBeGreaterThanOrEqual(source.lastIndexOf("slug:"))
    expect(issue.start).toBeLessThan(source.indexOf("title:"))
  })

  it("checks real Java fences and directives, not samples in inline code or longer fences", () => {
    const source = (
      header +
      [
        "## 章节 :advanced",
        "",
        "`:advanced` and `::ponder{src=wrong}`",
        "",
        "````markdown",
        "```java lines=7-2",
        "::litematica{src=wrong}",
        "```",
        "````",
        "",
        "~~~java lines=9-3",
        "~~~",
        "",
        '::litematica{url="MicroTiming/%2e%2e/private.litematic"}',
        "",
        '::ponder{src="MicroTiming/example.ponder.ts"}',
        "",
        "Outside a heading :advanced",
      ].join("\n")
    ).replaceAll("\n", "\r\n")
    const { issues } = analyzeArticle(article, `\uFEFF${source}`)!
    expect(issues.map(({ start, end }) => source.slice(start - 1, end - 1))).toEqual([
      "~~~java lines=9-3",
      '::litematica{url="MicroTiming/%2e%2e/private.litematic"}',
      ":advanced",
    ])
  })
})

function apply(prefix: string, target: string) {
  const source = header + prefix
  const result = complete(analyzeArticle(article, source)!, prefix, source.length, "")
  if (!result || !("glob" in result)) throw new Error("Expected path completion")
  return source.slice(header.length, result.start) + insertPath(result, article, target)
}

function offered(prefix: string, trigger?: string) {
  const source = header + prefix
  return (
    complete(analyzeArticle(article, source)!, prefix, source.length, "", trigger) !== undefined
  )
}

describe("GTMC completion edits", () => {
  it("uses the repository root for embeds and the article directory for Markdown and wiki links", () => {
    expect(apply('::litematica{url="Me', "Mechanics/farm.litematic")).toBe(
      '::litematica{url="Mechanics/farm.litematic',
    )
    expect(apply("![view](im", "Mechanics/img/红石 #1.png")).toBe("![view](./img/红石%20%231.png")
    expect(apply("[[Intro|A", "A/Intro.zh.md")).toBe("[[Intro|../A/Intro.zh.md")
    expect(apply("[Intro](/A", "A/Intro.zh.md")).toBe("[Intro](/A/Intro.zh.md")
  })

  it("separates a path from its YAML key", () => {
    const path = "A/Rails.en.md"
    function translate(prefix: string) {
      const source = `---\n${prefix}`
      const plan = complete(analyzeArticle(path, source, true)!, prefix, source.length, "")
      if (!plan || !("glob" in plan)) throw new Error("Expected a source path")
      return source.slice(4, plan.start) + insertPath(plan, path, "A/Rails.zh.md")
    }
    expect(translate("translates:")).toBe("translates: ./Rails.zh.md")
    expect(translate('translates:"./R')).toBe('translates: "./Rails.zh.md')
    expect(translate("translates: ./R")).toBe("translates: ./Rails.zh.md")
  })

  it("does not offer directives while typing a colon after a word", () => {
    for (const prefix of ["Steps:", "注意:", "**Steps**:", "- at 12:"]) {
      expect(offered(prefix, ":")).toBe(false)
      expect(offered(prefix)).toBe(true)
    }
    expect(offered("See :", ":")).toBe(true)
    expect(offered("::", ":")).toBe(true)
  })

  it("only offers source chapters for a chapter translation", () => {
    const source = "---\ntranslates: ./R\nchapter-title: Rails\n---\n"
    const path = "A/README.en.md"
    const partial = "---\ntranslates: ./R"
    const unfinished = complete(
      analyzeArticle(path, partial, true)!,
      "translates: ./R",
      partial.length,
      "",
    )
    if (!unfinished || !("glob" in unfinished)) {
      throw new Error("Expected a source path before the YAML closing delimiter")
    }
    expect(insertPath(unfinished, path, "A/README.zh.md")).toBe("./README.zh.md")
    const plan = complete(
      analyzeArticle(path, source, true)!,
      "translates: ./R",
      source.indexOf("\nchapter"),
      "",
    )
    if (!plan || !("glob" in plan)) throw new Error("Expected a source path")
    expect(insertPath(plan, path, "A/README.zh.md")).toBe("./README.zh.md")
    expect(insertPath(plan, path, "A/Rails.zh.md")).toBeUndefined()
    expect(insertPath(plan, path, "B/README.en.md")).toBeUndefined()
  })

  it("omits used Java fields and suppresses suggestions in literal examples", () => {
    const prefix = "```java mc=1.20.1 ma"
    const source = header + prefix
    const plan = complete(analyzeArticle(article, source)!, prefix, source.length, "")
    if (!plan || !("items" in plan)) throw new Error("Expected Java suggestions")
    expect(source.slice(plan.start)).toBe("ma")
    expect(plan.items.some((item) => item.label === "mc=")).toBe(false)
    expect(plan.items.some((item) => item.label === "mapping=")).toBe(true)
    const example = `${header}\n\`\`\`\`md\n${prefix}`
    expect(complete(analyzeArticle(article, example)!, prefix, example.length, "")).toBeUndefined()
  })
})
