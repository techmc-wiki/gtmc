import { spawnSync } from "node:child_process"

import { getWorkspaceRoot } from "@/lib/workspace-paths"

import {
  createContentArtifactCache,
  restoreContentArtifacts,
  saveContentArtifacts,
} from "./lib/content-artifact-cache"
import { createLogger, runBuildStep } from "./lib/logger"
import { run, runScript } from "./lib/run"

const logger = createLogger("vercel")
const startedAt = performance.now()

const LATEST_ARTICLES_BRANCHES: Record<string, true> = {
  dev: true,
  prod: true,
}

function shouldPullLatestArticles() {
  // Vercel builds from a detached checkout, so its branch env var takes priority.
  const vercelBranch = process.env.VERCEL_GIT_COMMIT_REF?.trim()
  if (vercelBranch) return LATEST_ARTICLES_BRANCHES[vercelBranch] === true

  const result = spawnSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], {
    cwd: getWorkspaceRoot(),
    encoding: "utf-8",
  })
  const branch = result.status === 0 ? result.stdout?.trim() : undefined
  return branch ? LATEST_ARTICLES_BRANCHES[branch] === true : false
}

logger.event("build.started")
runBuildStep(logger, "repository.prepare", () => {
  // Submodules, .gitconfig, and tag fetches all belong to the workspace root.
  const cwd = getWorkspaceRoot()
  run("git", ["config", "--local", "include.path", ".gitconfig"], { cwd })
  const submoduleUpdate = ["submodule", "update", "--init", "--recursive"]
  const articlesUpdate = shouldPullLatestArticles()
    ? [...submoduleUpdate, "--remote", "content/articles"]
    : [...submoduleUpdate, "content/articles"]
  run("git", articlesUpdate, { cwd })
  run("git", [...submoduleUpdate, "content/glossary"], { cwd })
  run("git", [...submoduleUpdate, "content/properties"], { cwd })
  run("git", ["fetch", "--tags"], { cwd })
})

const contentCache = createContentArtifactCache()
const restoredContent = contentCache ? restoreContentArtifacts(contentCache) : false

if (restoredContent) {
  process.env.GTMC_SKIP_CONTENT_BUILD = "true"
  runBuildStep(logger, "repository.contributors", () =>
    runScript("scripts/generate-repository-contributor-stats.ts"),
  )
} else {
  delete process.env.GTMC_SKIP_CONTENT_BUILD
}
runBuildStep(logger, "application.build", () => runScript("scripts/build.ts"))

if (contentCache && !restoredContent) {
  saveContentArtifacts(contentCache)
}

logger.event("build.completed", {
  content_cache: restoredContent ? "hit" : "miss",
  duration_ms: Math.round(performance.now() - startedAt),
})
