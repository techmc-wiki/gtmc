import { describe, expect, it } from "vite-plus/test"

import {
  findSimulation,
  publicationHref,
  publishedSimulations,
  SIMULATIONS_ROUTE,
} from "./publication-catalog"
import type { SimIndex } from "./sim-index"

const MANIFEST = "a".repeat(64)
const OTHER_MANIFEST = "b".repeat(64)

describe("publication catalog", () => {
  it("strips the schematic extension and encodes each segment", () => {
    expect(publicationHref("chapters/2 pistons/door.litematic")).toBe(
      `${SIMULATIONS_ROUTE}/chapters/2%20pistons/door`,
    )
  })

  it("keeps failed compiles out of the list", () => {
    const index: SimIndex = {
      "chapters/a/door.litematic": { manifest: MANIFEST },
      "chapters/a/broken.litematic": { error: "sidecar rejected" },
    }

    expect(publishedSimulations(index).map((simulation) => simulation.repoPath)).toEqual([
      "chapters/a/door.litematic",
    ])
  })

  it("disambiguates schematics that share a filename", () => {
    const index: SimIndex = {
      "chapters/a/door.litematic": { manifest: MANIFEST },
      "chapters/b/door.litematic": { manifest: OTHER_MANIFEST },
    }

    expect(publishedSimulations(index).map((simulation) => simulation.title)).toEqual([
      "Door · A",
      "Door · B",
    ])
  })

  it("resolves decoded segments with or without the extension", () => {
    const index: SimIndex = { "chapters/a/door.litematic": { manifest: MANIFEST } }

    expect(findSimulation(index, ["chapters", "a", "door"])?.manifest).toBe(MANIFEST)
    expect(findSimulation(index, ["chapters", "a", "door.litematic"])?.manifest).toBe(MANIFEST)
    expect(findSimulation(index, ["chapters", "b", "door"])).toBeNull()
  })

  it("refuses traversal and empty paths", () => {
    const index: SimIndex = { "chapters/a/door.litematic": { manifest: MANIFEST } }

    expect(findSimulation(index, [])).toBeNull()
    expect(findSimulation(index, ["..", "door"])).toBeNull()
    expect(findSimulation(index, ["chapters", "", "door"])).toBeNull()
    expect(findSimulation(index, ["chapters", "a\\door"])).toBeNull()
  })
})
