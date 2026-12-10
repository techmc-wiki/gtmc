import { describe, expect, it } from "vite-plus/test"

import type { MicrotimingIndex } from "./microtiming-index"
import {
  findMicrotiming,
  publicationHref,
  publishedMicrotimings,
  MICROTIMING_ROUTE,
} from "./publication-catalog"

const MANIFEST = "a".repeat(64)
const OTHER_MANIFEST = "b".repeat(64)

describe("publication catalog", () => {
  it("strips the schematic extension and encodes each segment", () => {
    expect(publicationHref("chapters/2 pistons/door.litematic")).toBe(
      `${MICROTIMING_ROUTE}/chapters/2%20pistons/door`,
    )
  })

  it("keeps failed compiles out of the list", () => {
    const index: MicrotimingIndex = {
      "chapters/a/door.litematic": { manifest: MANIFEST },
      "chapters/a/broken.litematic": { error: "sidecar rejected" },
    }

    expect(publishedMicrotimings(index).map((microtiming) => microtiming.repoPath)).toEqual([
      "chapters/a/door.litematic",
    ])
  })

  it("disambiguates schematics that share a filename", () => {
    const index: MicrotimingIndex = {
      "chapters/a/door.litematic": { manifest: MANIFEST },
      "chapters/b/door.litematic": { manifest: OTHER_MANIFEST },
    }

    expect(publishedMicrotimings(index).map((microtiming) => microtiming.title)).toEqual([
      "Door · A",
      "Door · B",
    ])
  })

  it("resolves decoded segments with or without the extension", () => {
    const index: MicrotimingIndex = { "chapters/a/door.litematic": { manifest: MANIFEST } }

    expect(findMicrotiming(index, ["chapters", "a", "door"])?.manifest).toBe(MANIFEST)
    expect(findMicrotiming(index, ["chapters", "a", "door.litematic"])?.manifest).toBe(MANIFEST)
    expect(findMicrotiming(index, ["chapters", "b", "door"])).toBeNull()
  })

  it("resolves percent-encoded page params as well as decoded metadata params", () => {
    const index: MicrotimingIndex = {
      "chapters/a/torch&comparator2.litematic": { manifest: MANIFEST },
      "chapters/a/100%lamp.litematic": { manifest: OTHER_MANIFEST },
    }

    expect(findMicrotiming(index, ["chapters", "a", "torch%26comparator2"])?.manifest).toBe(
      MANIFEST,
    )
    expect(findMicrotiming(index, ["chapters", "a", "torch&comparator2"])?.manifest).toBe(MANIFEST)
    expect(
      findMicrotiming(index, ["chapters", "a", "torch%26comparator2.litematic"])?.manifest,
    ).toBe(MANIFEST)
    expect(findMicrotiming(index, ["chapters", "a", "100%25lamp"])?.manifest).toBe(OTHER_MANIFEST)
    expect(findMicrotiming(index, ["chapters", "a", "100%lamp"])?.manifest).toBe(OTHER_MANIFEST)
    expect(findMicrotiming(index, ["chapters", "%2E%2E", "torch&comparator2"])).toBeNull()
  })

  it("refuses traversal and empty paths", () => {
    const index: MicrotimingIndex = { "chapters/a/door.litematic": { manifest: MANIFEST } }

    expect(findMicrotiming(index, [])).toBeNull()
    expect(findMicrotiming(index, ["..", "door"])).toBeNull()
    expect(findMicrotiming(index, ["chapters", "", "door"])).toBeNull()
    expect(findMicrotiming(index, ["chapters", "a\\door"])).toBeNull()
  })
})
