import fs from "node:fs"
import path from "node:path"

import { createPonderResources } from "@gtmc/ponder"
import { bakePonderResources } from "@gtmc/ponder/bake"

import { generatePonderSceneAssets } from "@/lib/ponder/static-generation"
import { workspacePath } from "@/lib/workspace-paths"

import { createLogger, describeError } from "./lib/logger"

const logger = createLogger("ponder-assets")

async function main(): Promise<void> {
  const packZip = fs.readFileSync(path.join(process.cwd(), "public", "pack.zip"))
  const blockData: unknown = JSON.parse(
    fs.readFileSync(workspacePath("packages", "ponder", "data", "blocks-1.21.5.json"), "utf-8"),
  )

  const { atlasPng, resources } = await bakePonderResources({ packZip, blockData })

  const resourcesDir = path.join(process.cwd(), "public", "ponder-assets")
  fs.mkdirSync(resourcesDir, { recursive: true })
  fs.writeFileSync(path.join(resourcesDir, "atlas.png"), atlasPng)
  fs.writeFileSync(path.join(resourcesDir, "resources.json"), JSON.stringify(resources))

  const result = await generatePonderSceneAssets({
    articlesPath: workspacePath("content", "articles"),
    artifactDir: path.join(process.cwd(), "data", "articles"),
    outputDir: path.join(process.cwd(), "public", "ponder"),
    resources: createPonderResources(resources),
  })

  for (const issue of result.issues) {
    logger.error(
      "ponder-assets.reference.rejected",
      { artifact: issue.artifact, path: issue.reference },
      issue.message ? `${issue.kind}: ${issue.message}` : issue.kind,
    )
  }

  for (const warning of result.warnings) {
    logger.warn("ponder-assets.scene.warning", { path: warning.reference }, warning.message)
  }

  logger.event("ponder-assets.generated", {
    referenced: result.referenceCount,
    compiled: result.compiledCount,
    rejected: result.issues.length,
  })

  if (result.issues.length > 0 && process.env.NODE_ENV !== "development") {
    process.exitCode = 1
  }
}

main().catch((error: unknown) => {
  logger.error("ponder-assets.failed", {}, describeError(error))
  process.exitCode = 1
})
