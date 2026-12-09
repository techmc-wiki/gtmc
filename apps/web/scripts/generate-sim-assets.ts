import fs from "node:fs"
import path from "node:path"

import { createPonderResources, type PonderResourcesJson } from "@gtmc/ponder"

import { generateSimAssets } from "@/lib/ponder/sim/static-generation"
import { workspacePath } from "@/lib/workspace-paths"

import { createLogger, describeError } from "./lib/logger"

const logger = createLogger("sim-assets")

try {
  const resourcesPath = path.join(process.cwd(), "public", "ponder-assets", "resources.json")
  const resourcesJson: PonderResourcesJson = JSON.parse(fs.readFileSync(resourcesPath, "utf-8"))
  const { referenceCount, index } = generateSimAssets({
    articlesPath: workspacePath("content", "articles"),
    artifactDir: path.join(process.cwd(), "data", "articles"),
    outputDir: path.join(process.cwd(), "public", "sim"),
    resources: createPonderResources(resourcesJson),
  })
  fs.writeFileSync(path.join(process.cwd(), "data", "sim-index.json"), JSON.stringify(index))

  let compiled = 0
  let rejected = 0
  for (const [repoPath, entry] of Object.entries(index)) {
    if ("error" in entry) {
      logger.error("sim-assets.reference.rejected", { path: repoPath }, entry.error)
      rejected++
    } else {
      compiled++
    }
  }
  logger.event("sim-assets.generated", { referenced: referenceCount, compiled, rejected })
} catch (error: unknown) {
  logger.error("sim-assets.failed", {}, describeError(error))
  process.exitCode = 1
}
