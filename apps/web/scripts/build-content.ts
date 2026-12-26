import { createLogger, describeError, runBuildStep } from "./lib/logger"
import { runScriptAsync } from "./lib/run"

const logger = createLogger("content")

// Each pipeline runs in order. Independent pipelines can start together.
const pipelines = [
  [["repository-contributors", "generate-repository-contributor-stats"]],
  [
    ["manifest", "generate-article-manifest"],
    ["article-content", "generate-article-content"],
    ["schematic-assets", "generate-schematic-assets"],
    ["ponder-assets", "generate-ponder-assets"],
    ["microtiming-assets", "generate-microtiming-assets"],
  ],
  [["glossary", "generate-glossary-manifest"]],
] as const

async function main(): Promise<void> {
  const startedAt = performance.now()
  const stageCount = pipelines.reduce((count, pipeline) => count + pipeline.length, 0)
  logger.event("content.started", { stage_count: stageCount })

  await Promise.all(
    pipelines.map((pipeline) =>
      pipeline.reduce<Promise<void>>(
        (previous, [name, script]) =>
          previous.then(() =>
            runBuildStep(logger, name, () => runScriptAsync(`scripts/${script}.ts`)),
          ),
        Promise.resolve(),
      ),
    ),
  )

  logger.event("content.completed", {
    duration_ms: Math.round(performance.now() - startedAt),
    stage_count: stageCount,
  })
}

main().catch((error: unknown) => {
  logger.error("content.failed", {}, describeError(error))
  process.exit(1)
})
