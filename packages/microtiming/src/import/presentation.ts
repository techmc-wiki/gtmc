import { SimError } from "../errors"
import {
  type CameraCue,
  type DoorHalf,
  type IntroAddition,
  isRecord,
  type LocalizedInline,
  type Pos,
  type Step,
  STEP_KINDS,
  type StepKind,
} from "../wire"
import { fields, intIn, readStrictJson, triple } from "./sidecar"
import { pointerKey } from "./strict-json"

export type At =
  | { gameTick: number; event?: never }
  | { event: StepKind; pos: Pos; gameTick?: number; block?: string; nth?: number }
export type IntroCue = IntroAddition
export type PresentationCue = { at: At } & (
  | { camera: CameraCue }
  | { text: LocalizedInline; ticks: number }
  | { outline: { pos: Pos; color?: string } }
)
/** A validated `.presentation.json`. */
export interface PresentationFile {
  intro: IntroCue[]
  cues: PresentationCue[]
  branches: Record<string, PresentationCue[] | Partial<Record<DoorHalf, PresentationCue[]>>>
}

const REGISTRY_ID = /^[a-z0-9_.-]+:[a-z0-9_./-]+$/
const MAX_TEXT = 500
const MAX_TICKS = 1200

function schema(pointer: string, message: string): never {
  throw new SimError("E_INTERACTION_SCHEMA", message, { pointer })
}

function finite(v: unknown, pointer: string, min: number, max: number): number {
  return typeof v === "number" && Number.isFinite(v) && v >= min && v <= max
    ? v
    : schema(pointer, `expected number in [${min}, ${max}]`)
}

function nonEmpty(v: unknown, pointer: string, message: string): string {
  return typeof v === "string" && v.length > 0 ? v : schema(pointer, message)
}

const line = (value: unknown, at: string) => {
  if (typeof value !== "string" || value.length === 0 || value.length > MAX_TEXT) {
    schema(at, `expected between 1 and ${MAX_TEXT} characters`)
  }
  return value
}
function localized(v: unknown, pointer: string): LocalizedInline {
  const text = fields(v, pointer, ["en", "zh"])
  return { en: line(text.en, `${pointer}/en`), zh: line(text.zh, `${pointer}/zh`) }
}

function camera(v: unknown, pointer: string): CameraCue {
  const cameraFields = fields(v, pointer, ["yaw", "pitch", "ticks"])
  return {
    yaw: finite(cameraFields.yaw, `${pointer}/yaw`, -360, 360),
    pitch: finite(cameraFields.pitch, `${pointer}/pitch`, -360, 360),
    ticks: intIn(cameraFields.ticks, `${pointer}/ticks`, 1, MAX_TICKS),
  }
}

function isStepKind(value: unknown): value is StepKind {
  return typeof value === "string" && Object.hasOwn(STEP_KINDS, value)
}

function anchor(v: unknown, pointer: string): At {
  const raw = fields(v, pointer, [], ["gameTick", "event", "pos", "block", "nth"])
  const gameTick =
    raw.gameTick === undefined
      ? undefined
      : intIn(raw.gameTick, `${pointer}/gameTick`, 0, Number.MAX_SAFE_INTEGER)
  if (raw.event === undefined) {
    if (gameTick === undefined) schema(pointer, "expected gameTick or event")
    for (const key of ["pos", "block", "nth"]) {
      if (raw[key] !== undefined) schema(`${pointer}/${key}`, `${key} requires event`)
    }
    return { gameTick }
  }
  if (!isStepKind(raw.event)) schema(`${pointer}/event`, "unknown step kind")
  const at: At = { event: raw.event, pos: triple(raw.pos, `${pointer}/pos`) }
  if (gameTick !== undefined) at.gameTick = gameTick
  if (raw.block !== undefined) {
    if (typeof raw.block !== "string" || !REGISTRY_ID.test(raw.block)) {
      schema(`${pointer}/block`, "expected registry id")
    }
    at.block = raw.block
  }
  if (raw.nth !== undefined) at.nth = intIn(raw.nth, `${pointer}/nth`, 1, Number.MAX_SAFE_INTEGER)
  return at
}

/** The single body key of a cue or intro entry, so two bodies (or none) are rejected. */
function bodyOf(raw: Record<string, unknown>, pointer: string, keys: readonly string[]): string {
  const [first, second] = keys.filter((key) => raw[key] !== undefined)
  if (first === undefined || second !== undefined) {
    schema(pointer, `expected exactly one of ${keys.join("|")}`)
  }
  return first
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
  const root = fields(readStrictJson(bytes, "presentation"), "", [], ["intro", "cues", "branches"])
  const branches: PresentationFile["branches"] = Object.create(null)
  if (root.branches !== undefined) {
    if (!isRecord(root.branches)) schema("/branches", "expected object")
    for (const [key, value] of Object.entries(root.branches)) {
      const pointer = `/branches/${pointerKey(key)}`
      if (Array.isArray(value)) {
        branches[key] = list(value, pointer, cue)
      } else {
        const halves = fields(value, pointer, [], ["lower", "upper"])
        const split: Partial<Record<DoorHalf, PresentationCue[]>> = {}
        for (const half of ["lower", "upper"] as const) {
          if (halves[half] !== undefined) {
            split[half] = list(halves[half], `${pointer}/${half}`, cue)
          }
        }
        branches[key] = split
      }
    }
  }
  return {
    intro: list(root.intro, "/intro", intro),
    cues: list(root.cues, "/cues", cue),
    branches,
  }
}

/** Finds the selected event, or all candidates when a cue does not specify an occurrence. */
export function matchAt(at: At, steps: readonly Step[], durationGt: number): Step[] {
  if (at.event === undefined || (at.gameTick !== undefined && at.gameTick > durationGt)) return []
  const { gameTick, event, pos, block, nth } = at
  const matches: Step[] = []
  let count = 0
  for (const step of steps) {
    if (gameTick !== undefined && step.tick > gameTick) break
    if (
      (gameTick === undefined || step.tick === gameTick) &&
      step.kind === event &&
      (block === undefined || step.block === block) &&
      step.pos !== null &&
      step.pos[0] === pos[0] &&
      step.pos[1] === pos[1] &&
      step.pos[2] === pos[2]
    ) {
      if (nth === undefined) matches.push(step)
      else if (++count === nth) return [step]
    }
  }
  return matches
}
