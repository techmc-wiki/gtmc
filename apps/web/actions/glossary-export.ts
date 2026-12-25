"use server"

import { z } from "zod"

import { requireAuth } from "@/lib/auth/guards"
import { fetchPublicGithub } from "@/lib/github/public-api"
import { exportGlossaryCsv } from "@/lib/glossary/export"
import { glossaryOperationsSchema } from "@/lib/glossary/operations"
import { findLineChange, type PreparedGlossary } from "@/lib/glossary/revision"
import {
  GLOSSARY_PULLS_URL,
  GLOSSARY_REPOSITORY,
  GLOSSARY_SOURCE_FILENAME,
} from "@/lib/glossary/source"

const contentsSchema = z.object({
  sha: z.string().min(1),
  encoding: z.literal("base64"),
  content: z.string(),
})

// raw.githubusercontent.com can serve a copy that is minutes old, even with a unique
// query string. The API returns the current file together with its blob SHA.
async function readUpstreamGlossary() {
  const response = await fetchPublicGithub(
    `repos/${GLOSSARY_REPOSITORY}/contents/${encodeURIComponent(GLOSSARY_SOURCE_FILENAME)}?ref=main`,
    10_000,
  )
  if (!response.ok) throw new Error(`Could not read the glossary: ${response.status}`)
  return contentsSchema.parse(await response.json())
}

export async function prepareGlossaryCsvAction(operations: unknown[]): Promise<PreparedGlossary> {
  await requireAuth()
  const validated = glossaryOperationsSchema.parse(operations)
  const { sha, content } = await readUpstreamGlossary()
  // Keep the UTF-8 BOM, which the upstream spreadsheet uses.
  const source = new TextDecoder("utf-8", { ignoreBOM: true, fatal: true }).decode(
    Buffer.from(content, "base64"),
  )
  const result = exportGlossaryCsv(source, validated)
  if (result.status !== "ready") return result
  return {
    ...result,
    revision: sha,
    lineChange: findLineChange(source, result.csv),
    pullsUrl: GLOSSARY_PULLS_URL,
  }
}

export async function isGlossaryRevisionCurrentAction(revision: string): Promise<boolean> {
  await requireAuth()
  const { sha } = await readUpstreamGlossary()
  return sha === revision
}
