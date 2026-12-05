import { describe, expect, test } from "vite-plus/test"

import { normalizeSchematicRepoPath, resolveSchematicAsset } from "./assets"

describe("normalizeSchematicRepoPath", () => {
  test("keeps repository-relative paths", () => {
    expect(normalizeSchematicRepoPath("data/farms/iron.litematic")).toBe(
      "data/farms/iron.litematic",
    )
  })

  test("strips leading slashes and the articles prefix", () => {
    expect(normalizeSchematicRepoPath("./articles/data/farm.litematic")).toBe("data/farm.litematic")
    expect(normalizeSchematicRepoPath("/data/farm.litematic")).toBe("data/farm.litematic")
    expect(normalizeSchematicRepoPath("data\\farm.litematic")).toBe("data/farm.litematic")
  })

  test("preserves spaces and hash characters", () => {
    expect(normalizeSchematicRepoPath("_Drafts/#03 尝试设计一台全树种树场.zip")).toBe(
      "_Drafts/#03 尝试设计一台全树种树场.zip",
    )
  })

  test("decodes percent-encoded input", () => {
    expect(normalizeSchematicRepoPath("data/iron%20farm.litematic")).toBe(
      "data/iron farm.litematic",
    )
  })

  test("rejects traversal, external URLs, and empty input", () => {
    expect(normalizeSchematicRepoPath("../farm.litematic")).toBeNull()
    expect(normalizeSchematicRepoPath("data/../../farm.litematic")).toBeNull()
    expect(normalizeSchematicRepoPath("https://example.com/farm.litematic")).toBeNull()
    expect(normalizeSchematicRepoPath("//example.com/farm.litematic")).toBeNull()
    expect(normalizeSchematicRepoPath("   ")).toBeNull()
  })
})

describe("resolveSchematicAsset", () => {
  test("encodes every path segment", () => {
    expect(resolveSchematicAsset("_Drafts/#03 树场.zip")).toEqual({
      repoPath: "_Drafts/#03 树场.zip",
      url: "/schematics/_Drafts/%2303%20%E6%A0%91%E5%9C%BA.zip",
    })
  })

  test("returns null for invalid references", () => {
    expect(resolveSchematicAsset("../farm.litematic")).toBeNull()
  })
})
