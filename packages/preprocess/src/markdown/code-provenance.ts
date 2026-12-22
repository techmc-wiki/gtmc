export const DEFAULT_MINECRAFT_VERSION = "1.20.1"
export const DEFAULT_MAPPING_NAME = "yarn"
export const JAVA_CODE_PROVENANCE_META_PROPERTY = "dataJavaProvenanceMeta"

const PROVENANCE_KEYS = new Set(["mc", "mapping", "decompiler", "file", "lines"])
const VERSION_RE = /^[A-Za-z0-9][A-Za-z0-9._+-]*$/
const TOOL_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/
const TOOL_VERSION_RE = /^[A-Za-z0-9][A-Za-z0-9._+:-]*$/

export interface CodeToolReference {
  name: string
  version?: string
}

export interface CodeLineRange {
  start: number
  end?: number
}

export interface ResolvedJavaCodeProvenance {
  minecraftVersion: string
  mapping: CodeToolReference
  decompiler?: CodeToolReference
  file?: string
  lines?: CodeLineRange
}

export interface CodeReference extends ResolvedJavaCodeProvenance {
  id: string
  blockIndex: number
  language: "java"
  codeHash: string
  markdownLine: number
}

type CodeProvenanceErrorCode =
  | "expected-field"
  | "unknown-field"
  | "duplicate-field"
  | "empty-value"
  | "invalid-minecraft-version"
  | "invalid-tool"
  | "invalid-file"
  | "invalid-lines"

export class CodeProvenanceSyntaxError extends Error {
  readonly code: CodeProvenanceErrorCode

  constructor(code: CodeProvenanceErrorCode, message: string) {
    super(message)
    this.name = "CodeProvenanceSyntaxError"
    this.code = code
  }
}

function parseToolReference(value: string, field: "mapping" | "decompiler"): CodeToolReference {
  const parts = value.split("@")
  const name = parts[0]
  const version = parts[1]

  if (
    parts.length > 2 ||
    !name ||
    !TOOL_NAME_RE.test(name) ||
    (version !== undefined && (!version || !TOOL_VERSION_RE.test(version)))
  ) {
    throw new CodeProvenanceSyntaxError("invalid-tool", `${field} must use name or name@version`)
  }

  return {
    name: name.toLowerCase(),
    ...(version ? { version } : {}),
  }
}

function parseLineRange(value: string): CodeLineRange {
  const match = /^(\d+)(?:-(\d+))?$/.exec(value)
  if (!match) {
    throw new CodeProvenanceSyntaxError(
      "invalid-lines",
      "lines must be a positive line number or start-end range",
    )
  }

  const start = Number.parseInt(match[1], 10)
  const end = match[2] ? Number.parseInt(match[2], 10) : undefined
  if (start < 1 || (end !== undefined && end < start)) {
    throw new CodeProvenanceSyntaxError("invalid-lines", "lines must be a positive ascending range")
  }

  return { start, ...(end !== undefined ? { end } : {}) }
}

export function parseJavaCodeProvenance(
  meta: string | null | undefined,
): ResolvedJavaCodeProvenance {
  const values = new Map<string, string>()
  const trimmedMeta = meta?.trim() ?? ""

  if (trimmedMeta) {
    for (const token of trimmedMeta.split(/\s+/)) {
      const separatorIndex = token.indexOf("=")
      if (separatorIndex <= 0) {
        throw new CodeProvenanceSyntaxError(
          "expected-field",
          `expected key=value metadata, received "${token}"`,
        )
      }

      const key = token.slice(0, separatorIndex)
      const value = token.slice(separatorIndex + 1)
      if (!PROVENANCE_KEYS.has(key)) {
        throw new CodeProvenanceSyntaxError(
          "unknown-field",
          `unknown Java provenance field "${key}"`,
        )
      }
      if (values.has(key)) {
        throw new CodeProvenanceSyntaxError(
          "duplicate-field",
          `duplicate Java provenance field "${key}"`,
        )
      }
      if (!value) {
        throw new CodeProvenanceSyntaxError(
          "empty-value",
          `Java provenance field "${key}" cannot be empty`,
        )
      }
      values.set(key, value)
    }
  }

  const minecraftVersion = values.get("mc") ?? DEFAULT_MINECRAFT_VERSION
  if (!VERSION_RE.test(minecraftVersion)) {
    throw new CodeProvenanceSyntaxError(
      "invalid-minecraft-version",
      "mc must be a Minecraft version without whitespace",
    )
  }

  const mapping = parseToolReference(values.get("mapping") ?? DEFAULT_MAPPING_NAME, "mapping")
  const decompilerValue = values.get("decompiler")
  const file = values.get("file")
  if (file && (file.includes("`") || /\p{Cc}/u.test(file))) {
    throw new CodeProvenanceSyntaxError(
      "invalid-file",
      "file must be a printable path without backticks",
    )
  }

  const linesValue = values.get("lines")
  return {
    minecraftVersion,
    mapping,
    ...(decompilerValue ? { decompiler: parseToolReference(decompilerValue, "decompiler") } : {}),
    ...(file ? { file } : {}),
    ...(linesValue ? { lines: parseLineRange(linesValue) } : {}),
  }
}

export function formatToolReference(tool: CodeToolReference): string {
  return tool.version ? `${tool.name.toUpperCase()}@${tool.version}` : tool.name.toUpperCase()
}

export function formatLineRange(lines: CodeLineRange): string {
  return lines.end === undefined ? String(lines.start) : `${lines.start}-${lines.end}`
}

export function formatCodeProvenanceLabel(provenance: ResolvedJavaCodeProvenance): string {
  const parts = [
    "JAVA",
    `MC ${provenance.minecraftVersion}`,
    formatToolReference(provenance.mapping),
  ]
  if (provenance.decompiler) {
    parts.push(formatToolReference(provenance.decompiler))
  }
  if (provenance.file) {
    parts.push(
      provenance.lines
        ? `${provenance.file}:${formatLineRange(provenance.lines)}`
        : provenance.file,
    )
  } else if (provenance.lines) {
    parts.push(`L${formatLineRange(provenance.lines)}`)
  }
  return parts.join(" / ")
}
