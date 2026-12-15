import { load as yamlLoad, YAML11_SCHEMA } from "js-yaml"

/**
 * Detects the explicit skip flag in article frontmatter. The draft tree only
 * needs this one field, so it can avoid a full gray-matter parse on requests.
 */
export function shouldSkipArticleFile(content: string): boolean {
  const normalized = content.startsWith("\uFEFF") ? content.slice(1) : content
  if (!normalized.startsWith("---") || normalized.charAt(3) === "-") return false

  const firstNewline = normalized.indexOf("\n")
  if (firstNewline === -1) return false

  let frontMatter = normalized.slice(firstNewline + 1)
  const closeIndex = frontMatter.indexOf("\n---")
  if (closeIndex !== -1) frontMatter = frontMatter.slice(0, closeIndex)

  const data = yamlLoad(frontMatter, { schema: YAML11_SCHEMA })
  if (data === null || typeof data !== "object" || Array.isArray(data)) return false
  return (data as Record<string, unknown>).skip === true
}
