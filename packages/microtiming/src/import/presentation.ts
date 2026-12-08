import { SimError } from "../errors"
import { type CameraCue, type LocalizedInline, type Pos, type Step } from "../wire"
import { LIMITS } from "./litematic"
import { fields, parseStrictJson, triple } from "./sidecar"

/** A block event an author cue points at, in simulation coordinates. */
export interface Anchor {
  kind: string
  block: string
  pos: Pos
  /** 1-based occurrence of the matched step; omit when the anchor is unambiguous. */
  nth?: number
}
export type IntroCue = { camera: CameraCue } | { text: LocalizedInline }
export type PresentationCue =
  | { at: Anchor; camera: CameraCue }
  | { at: Anchor; text: LocalizedInline; ticks: number }
  | { at: Anchor; outline: { pos: Pos; color?: string } }
/** A validated `.presentation.json`. */
export interface PresentationFile {
  intro: IntroCue[]
  cues: PresentationCue[]
}

const REGISTRY_ID = /^[a-z0-9_.-]+:[a-z0-9_./-]+$/
const MAX_TEXT = 500
const MAX_TICKS = 1200

function schema(pointer: string, message: string): never {
  throw new SimError("E_INTERACTION_SCHEMA", message, { pointer })
}

function intIn(v: unknown, pointer: string, min: number, max: number): number {
  return typeof v === "number" && Number.isSafeInteger(v) && v >= min && v <= max
    ? v
    : schema(pointer, `expected integer in [${min}, ${max}]`)
}

function finite(v: unknown, pointer: string, min: number, max: number): number {
  return typeof v === "number" && Number.isFinite(v) && v >= min && v <= max
    ? v
    : schema(pointer, `expected number in [${min}, ${max}]`)
}

function nonEmpty(v: unknown, pointer: string, message: string): string {
  return typeof v === "string" && v.length > 0 ? v : schema(pointer, message)
}

function localized(v: unknown, pointer: string): LocalizedInline {
  const text = fields(v, pointer, ["en", "zh"])
  const line = (value: unknown, at: string) => {
    if (typeof value !== "string" || value.length === 0 || value.length > MAX_TEXT) {
      schema(at, `expected between 1 and ${MAX_TEXT} characters`)
    }
    return value
  }
  return { en: line(text.en, `${pointer}/en`), zh: line(text.zh, `${pointer}/zh`) }
}

function camera(v: unknown, pointer: string): CameraCue {
  const cue = fields(v, pointer, ["yaw", "pitch", "ticks"])
  return {
    yaw: finite(cue.yaw, `${pointer}/yaw`, -360, 360),
    pitch: finite(cue.pitch, `${pointer}/pitch`, -360, 360),
    ticks: intIn(cue.ticks, `${pointer}/ticks`, 1, MAX_TICKS),
  }
}

function anchor(v: unknown, pointer: string): Anchor {
  const raw = fields(v, pointer, ["kind", "block", "pos"], ["nth"])
  const out: Anchor = {
    kind: nonEmpty(raw.kind, `${pointer}/kind`, "expected non-empty string"),
    block: nonEmpty(raw.block, `${pointer}/block`, "expected registry id"),
    pos: triple(raw.pos, `${pointer}/pos`),
  }
  if (!REGISTRY_ID.test(out.block)) schema(`${pointer}/block`, "expected registry id")
  if (raw.nth !== undefined) out.nth = intIn(raw.nth, `${pointer}/nth`, 1, 2 ** 31 - 1)
  return out
}

/** The single body key of a cue or intro entry, so two bodies (or none) are rejected. */
function bodyOf(raw: Record<string, unknown>, pointer: string, keys: readonly string[]): string {
  const present = keys.filter((key) => raw[key] !== undefined)
  if (present.length !== 1) schema(pointer, `expected exactly one of ${keys.join("|")}`)
  return present[0]!
}

function intro(v: unknown, pointer: string): IntroCue {
  const body = fields(v, pointer, [], ["camera", "text"])
  const key = bodyOf(body, pointer, ["camera", "text"])
  return key === "camera"
    ? { camera: camera(body.camera, `${pointer}/camera`) }
    : { text: localized(body.text, `${pointer}/text`) }
}

function cue(v: unknown, pointer: string): PresentationCue {
  const body = fields(v, pointer, ["at"], ["camera", "text", "outline", "ticks"])
  const at = anchor(body.at, `${pointer}/at`)
  const key = bodyOf(body, pointer, ["camera", "text", "outline"])
  if (key === "camera") {
    if (body.ticks !== undefined) schema(`${pointer}/ticks`, "only text takes ticks")
    return { at, camera: camera(body.camera, `${pointer}/camera`) }
  }
  if (key === "text") {
    if (body.ticks === undefined) schema(`${pointer}/ticks`, "text requires ticks")
    return {
      at,
      text: localized(body.text, `${pointer}/text`),
      ticks: intIn(body.ticks, `${pointer}/ticks`, 1, MAX_TICKS),
    }
  }
  if (body.ticks !== undefined) schema(`${pointer}/ticks`, "only text takes ticks")
  const raw = fields(body.outline, `${pointer}/outline`, ["pos"], ["color"])
  const outline: { pos: Pos; color?: string } = {
    pos: triple(raw.pos, `${pointer}/outline/pos`),
  }
  if (raw.color !== undefined) {
    outline.color = nonEmpty(raw.color, `${pointer}/outline/color`, "expected non-empty string")
  }
  return { at, outline }
}

function list<T>(v: unknown, pointer: string, parse: (value: unknown, at: string) => T): T[] {
  if (v === undefined) return []
  if (!Array.isArray(v)) return schema(pointer, "expected array")
  return v.map((item, index) => parse(item, `${pointer}/${index}`))
}

/** Parses an authored presentation file that sits next to the `.interaction.json`. */
export function parsePresentation(bytes: Uint8Array): PresentationFile {
  if (bytes.length > LIMITS.sidecarBytes) {
    throw new SimError("E_IMPORT_INPUT_LIMIT", "presentation file too large", {
      completed: bytes.length,
      limit: LIMITS.sidecarBytes,
    })
  }
  let text: string
  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes)
  } catch {
    throw new SimError("E_INTERACTION_JSON", "presentation file is not UTF-8")
  }
  const root = fields(parseStrictJson(text), "", [], ["intro", "cues"])
  return {
    intro: list(root.intro, "/intro", intro),
    cues: list(root.cues, "/cues", cue),
  }
}

/**
 * Resolves an anchor to the cumulative write count of the step it names.
 *
 * Steps match on kind, block and exact position. An anchor with `nth` selects
 * that 1-based occurrence; one without `nth` must match exactly one step.
 */
export function resolveAnchor(anchor: Anchor, steps: readonly Step[]): number {
  const matches = steps.filter(
    (step) =>
      step.kind === anchor.kind &&
      step.block === anchor.block &&
      step.pos !== null &&
      step.pos[0] === anchor.pos[0] &&
      step.pos[1] === anchor.pos[1] &&
      step.pos[2] === anchor.pos[2],
  )
  const pointer = "/at"
  const fail = (matches: number, message: string): never => {
    throw new SimError("E_PRESENTATION_ANCHOR", message, {
      pointer,
      kind: anchor.kind,
      block: anchor.block,
      pos: anchor.pos,
      matches,
    })
  }
  if (anchor.nth === undefined) {
    if (matches.length !== 1) {
      fail(
        matches.length,
        matches.length === 0
          ? "anchor matches no step"
          : `anchor matches ${matches.length} steps; use nth to choose one`,
      )
    }
    return matches[0]!.writes
  }
  if (matches.length < anchor.nth) {
    fail(matches.length, `anchor has ${matches.length} matches, nth ${anchor.nth} is out of range`)
  }
  return matches[anchor.nth - 1]!.writes
}
