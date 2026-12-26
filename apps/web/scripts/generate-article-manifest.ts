import path from "node:path"

import { generateArticleManifest } from "@gtmc/preprocess"

import { ARTICLES_BUILD_REPOSITORY } from "@/lib/articles/source"
import { workspacePath } from "@/lib/workspace-paths"

import { createLogger, describeError } from "./lib/logger"

const logger = createLogger("manifest")
generateArticleManifest({
  articlesPath: workspacePath("content", "articles"),
  dataDir: path.join(process.cwd(), "data"),
  configDir: path.join(process.cwd(), "lib", "articles", "config"),
  getArticlesCommitUrl: (revision) =>
    `https://github.com/${ARTICLES_BUILD_REPOSITORY}/commit/${revision}`,
  logger,
}).catch((error: unknown) => {
  logger.error("manifest.failed", {}, describeError(error))
  process.exitCode = 1
})
