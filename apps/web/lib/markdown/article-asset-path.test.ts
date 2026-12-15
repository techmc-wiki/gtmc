import {
  resolveArticleAssetKey,
  resolveArticleAssetPath,
} from "@gtmc/preprocess/articles/article-asset-path"
import { describe, expect, test } from "vite-plus/test"

describe("resolveArticleAssetKey", () => {
  test("resolves relative and bare references against the article directory", () => {
    expect(resolveArticleAssetKey("./img/flow.png", "MicroTiming/block-entities.zh.md")).toBe(
      "MicroTiming/img/flow.png",
    )
    expect(resolveArticleAssetKey("img/flow.png", "MicroTiming/block-entities.en.md")).toBe(
      "MicroTiming/img/flow.png",
    )
  })

  test("treats leading slashes as article-root-relative", () => {
    expect(resolveArticleAssetKey("/img/banner.png", "MicroTiming/block-entities.zh.md")).toBe(
      "img/banner.png",
    )
  })

  test("resolves parent segments that stay inside the root", () => {
    expect(resolveArticleAssetKey("../Shared/img/a.png", "MicroTiming/tick.zh.md")).toBe(
      "Shared/img/a.png",
    )
  })

  test("rejects references that escape the articles root", () => {
    expect(resolveArticleAssetKey("../../img/a.png", "MicroTiming/tick.zh.md")).toBeNull()
    expect(resolveArticleAssetKey("../tick.png", "README.md")).toBeNull()
  })

  test("rejects external and empty references", () => {
    expect(resolveArticleAssetKey("https://example.com/a.png", "README.md")).toBeNull()
    expect(resolveArticleAssetKey("   ", "README.md")).toBeNull()
    expect(resolveArticleAssetKey(undefined, "README.md")).toBeNull()
  })
})

describe("resolveArticleAssetPath", () => {
  test("returns external URLs unchanged", () => {
    expect(resolveArticleAssetPath("https://example.com/a.png", "README.md")).toBe(
      "https://example.com/a.png",
    )
  })

  test("resolves local references to article-root-relative paths", () => {
    expect(resolveArticleAssetPath("./img/a.png", "Appendix/glossary.zh.md")).toBe(
      "Appendix/img/a.png",
    )
  })
})
