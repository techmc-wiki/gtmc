import { isReadmeLocaleFile } from "@gtmc/preprocess/articles/source-files"
import { load, YAML11_SCHEMA, YAMLException } from "js-yaml"
import * as vscode from "vscode"

export interface Issue {
  start: number
  end: number
  code: string
  message: string
}

export interface Metadata {
  start: number
  end: number
  bodyStart: number
  fields: string[]
  present: Map<string, number>
  skipped: boolean
  issues: Issue[]
}

function isObject(value: unknown): value is Record<string, unknown> {
  return (
    value !== null && typeof value === "object" && !Array.isArray(value) && !(value instanceof Date)
  )
}

function isText(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== ""
}

// The build's gray-matter reader is Node-only. Match its four sets of author fields
// without evaluating a language tag or treating arbitrary Markdown as an article.
export function readMetadata(
  path: string,
  text: string,
  inArticles: boolean,
): Metadata | undefined {
  const name = path.slice(path.lastIndexOf("/") + 1)
  const chapter = isReadmeLocaleFile(name)
  const translation = name.endsWith(".en.md")
  const opening = /^\uFEFF?---\r?\n/.exec(text)
  const start = opening?.[0].length ?? 0
  const closing = /^---\r?$/gm
  closing.lastIndex = start
  const close = opening && closing.exec(text)
  const end = opening ? (close?.index ?? text.length) : 0
  const yaml = text.slice(start, end)
  if (
    !inArticles &&
    !/^(?:chapter-title|is-advanced|translates|translated-from-revision):/m.test(yaml) &&
    !(/^slug:/m.test(yaml) && /^index:/m.test(yaml))
  ) {
    return undefined
  }

  const fields = [
    "skip",
    ...(translation
      ? ["translates", "translated-from-revision"]
      : ["slug", "index", "appendix", "revising"]),
    ...(chapter ? ["chapter-title", "intro-title"] : ["title", "description", "banner"]),
  ]
  if (!chapter && !translation) fields.push("is-advanced")
  const metadata: Metadata = {
    start,
    end,
    bodyStart: close ? Math.min(closing.lastIndex + 1, text.length) : end,
    fields,
    present: new Map(),
    skipped: false,
    issues: [],
  }
  const { issues, present } = metadata
  for (const match of yaml.matchAll(/^([\w-]+)[ \t]*:/gm)) {
    present.set(match[1], start + match.index)
  }
  if (!opening || !close) {
    issues.push({
      start: 0,
      end: Math.min(text.length, 3),
      code: "frontmatter",
      message: opening
        ? vscode.l10n.t("Close the YAML frontmatter with ---.")
        : vscode.l10n.t("Start the article with YAML frontmatter enclosed by --- lines."),
    })
    return metadata
  }

  function report(key: string, message: string) {
    const offset = present.get(key)
    issues.push({
      start: offset ?? 0,
      end: offset === undefined ? 3 : offset + key.length,
      code: "frontmatter",
      message,
    })
  }

  let data: unknown
  try {
    data = load(yaml, { schema: YAML11_SCHEMA })
  } catch (error) {
    const offset = error instanceof YAMLException ? start + (error.mark?.position ?? 0) : start
    const message = error instanceof YAMLException ? error.reason : String(error)
    issues.push({ start: offset, end: offset + 1, code: "yaml", message })
    return metadata
  }
  if (!isObject(data)) {
    report("", vscode.l10n.t("Article frontmatter must be a YAML mapping."))
    return metadata
  }
  if (data.skip === true) {
    metadata.skipped = true
    return metadata
  }
  for (const key of Object.keys(data)) {
    if (!fields.includes(key)) {
      report(key, vscode.l10n.t("Unknown field '{0}' for {1}.", key, name))
    }
  }
  for (const key of ["skip", "is-advanced", "revising", "appendix"]) {
    if (fields.includes(key) && key in data && typeof data[key] !== "boolean") {
      report(key, vscode.l10n.t("'{0}' must be true or false.", key))
    }
  }
  const title = chapter ? "chapter-title" : "title"
  if ((chapter || !translation || title in data) && !isText(data[title])) {
    report(title, vscode.l10n.t("Expected a non-empty '{0}'.", title))
  }
  const summary = chapter ? "intro-title" : "description"
  if (data[summary] != null && typeof data[summary] !== "string") {
    report(summary, vscode.l10n.t("'{0}' must be text.", summary))
  }
  if (!chapter && data.banner != null) {
    const banner = data.banner
    if (
      !isObject(banner) ||
      !isText(banner.src) ||
      (banner.alt != null && typeof banner.alt !== "string")
    ) {
      report(
        "banner",
        vscode.l10n.t("Provide a banner with a non-empty 'src' and optional 'alt' text."),
      )
    }
  }
  if (translation) {
    const source = data.translates
    if (
      !isText(source) ||
      /^(?:[a-z][\w+.-]*:|[\\/])/i.test(source) ||
      !source.endsWith(".md") ||
      source.endsWith(".en.md")
    ) {
      report(
        "translates",
        vscode.l10n.t("Set 'translates' to a relative path to the source Markdown file."),
      )
    }
    const revision = data["translated-from-revision"]
    if (
      revision !== undefined &&
      (typeof revision !== "string" || !/^[a-f0-9]{40}$/i.test(revision))
    ) {
      report(
        "translated-from-revision",
        vscode.l10n.t("Use the full 40-character source commit SHA."),
      )
    }
  } else {
    const nested = chapter && path.split("/").length > 2
    if (
      !(nested && data.slug === "") &&
      (!isText(data.slug) || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(data.slug))
    ) {
      report(
        "slug",
        vscode.l10n.t("Set 'slug' to lowercase letters and digits separated by single hyphens."),
      )
    }
    if ("index" in data && !Number.isInteger(data.index)) {
      report("index", vscode.l10n.t("'index' must be an integer."))
    }
  }
  return metadata
}
