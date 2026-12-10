import { createLogger, describeError, runBuildStep } from "./lib/logger"
import { runScriptAsync } from "./lib/run"

const logger = createLogger("content")
async function main(): Promise<void> {
  const startedAt = performance.now()
  logger.event("content.started", { stage_count: 8 })

  await Promise.all([
    runBuildStep(logger, "repository-contributors", () =>
      runScriptAsync("scripts/generate-repository-contributor-stats.ts"),
    ),
    runBuildStep(logger, "manifest", () => runScriptAsync("scripts/generate-article-manifest.ts"))
      .then(() =>
        runBuildStep(logger, "article-content", () =>
          runScriptAsync("scripts/generate-article-content.ts"),
        ),
      )
      .then(() =>
        runBuildStep(logger, "schematic-assets", () =>
          runScriptAsync("scripts/generate-schematic-assets.ts"),
        ),
      )
      .then(() =>
        runBuildStep(logger, "ponder-assets", () =>
          runScriptAsync("scripts/generate-ponder-assets.ts"),
        ),
      )
      .then(() =>
        runBuildStep(logger, "microtiming-assets", () =>
          runScriptAsync("scripts/generate-microtiming-assets.ts"),
        ),
      ),
    runBuildStep(logger, "glossary", () => runScriptAsync("scripts/generate-glossary-manifest.ts")),
    runBuildStep(logger, "draft-guides", () => runScriptAsync("scripts/stage-draft-guides.ts")),
  ])

  logger.event("content.completed", {
    duration_ms: Math.round(performance.now() - startedAt),
    stage_count: 8,
  })
}

main().catch((error: unknown) => {
  logger.error("content.failed", {}, describeError(error))
  process.exit(1)
})
