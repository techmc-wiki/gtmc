import path from "node:path"

import { generateSchematicAssets } from "@/lib/schematic/static-generation"
import { workspacePath } from "@/lib/workspace-paths"

import { createLogger, describeError } from "./lib/logger"

const logger = createLogger("schematic-assets")

try {
  const result = generateSchematicAssets({
    articlesPath: workspacePath("content", "articles"),
    artifactDir: path.join(process.cwd(), "data", "articles"),
    outputDir: path.join(process.cwd(), "public", "schematics"),
  })

  for (const issue of result.issues) {
    logger.error(
      "schematic-assets.reference.rejected",
      { artifact: issue.artifact, path: issue.reference },
      issue.kind,
    )
  }

  logger.event("schematic-assets.generated", {
    referenced: result.referenceCount,
    copied: result.copiedCount,
    rejected: result.issues.length,
  })

  if (result.issues.length > 0 && process.env.NODE_ENV !== "development") {
    process.exitCode = 1
  }
} catch (error: unknown) {
  logger.error("schematic-assets.failed", {}, describeError(error))
  process.exitCode = 1
}
