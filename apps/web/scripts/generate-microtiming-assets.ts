import fs from "node:fs"
import path from "node:path"

import { createPonderResources, type PonderResourcesJson } from "@gtmc/ponder"

import { generateMicrotimingAssets } from "@/lib/microtiming/static-generation"
import { workspacePath } from "@/lib/workspace-paths"

import { createLogger, describeError } from "./lib/logger"

const logger = createLogger("microtiming-assets")

try {
  const resourcesPath = path.join(process.cwd(), "public", "ponder-assets", "resources.json")
  const resourcesJson: PonderResourcesJson = JSON.parse(fs.readFileSync(resourcesPath, "utf-8"))
  const { referenceCount, index } = generateMicrotimingAssets({
    articlesPath: workspacePath("content", "articles"),
    artifactDir: path.join(process.cwd(), "data", "articles"),
    outputDir: path.join(process.cwd(), "public", "microtiming-assets"),
    resources: createPonderResources(resourcesJson),
  })
  fs.writeFileSync(
    path.join(process.cwd(), "data", "microtiming-index.json"),
    JSON.stringify(index),
  )

  let compiled = 0
  let rejected = 0
  for (const [repoPath, entry] of Object.entries(index)) {
    if ("error" in entry) {
      logger.error("microtiming-assets.reference.rejected", { path: repoPath }, entry.error)
      rejected++
    } else {
      compiled++
    }
  }
  logger.event("microtiming-assets.generated", { referenced: referenceCount, compiled, rejected })
} catch (error: unknown) {
  logger.error("microtiming-assets.failed", {}, describeError(error))
  process.exitCode = 1
}
