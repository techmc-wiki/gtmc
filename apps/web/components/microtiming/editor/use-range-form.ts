import type { Config } from "@gtmc/microtiming/edit"
import { isRecord } from "@gtmc/microtiming/wire"
import { useTranslations } from "next-intl"
import { useMemo, useState } from "react"

import { useProblemText } from "@/components/microtiming/editor/fields"
import { attempt, type PanelProps, shown } from "@/components/microtiming/editor/panel"
import {
  type Invalid,
  invalidAt,
  isPosition,
  NO_OFFSET,
  type Range,
  rangeBetween,
  rangeProblem,
  readPosition,
  sameJson,
  writeRange,
} from "@/lib/microtiming/editor-config"

export const PARTS = ["first", "second", "offset"] as const
type Part = (typeof PARTS)[number]
type Values = Record<Part, unknown>
type Typed = Record<Part, readonly string[]>

const POINTERS: Record<Part, string> = {
  first: "/bounds/min",
  second: "/bounds/max",
  offset: "/placementOffset",
}

function valuesOf({ bounds, placementOffset = NO_OFFSET }: Config): Values {
  const { min, max } = isRecord(bounds) ? bounds : {}
  return { first: min, second: max, offset: placementOffset }
}

/** Shows a wrong coordinate as the file has it, and a missing one as empty. */
function typedFrom(value: unknown): string[] {
  if (!Array.isArray(value) || value.length !== 3) return ["", "", ""]
  return value.map((entry: unknown) => JSON.stringify(entry))
}

function textsOf({ first, second, offset }: Values): Typed {
  return { first: typedFrom(first), second: typedFrom(second), offset: typedFrom(offset) }
}

function rangeOf(typed: Typed): Range | undefined {
  const first = readPosition(typed.first)
  const second = readPosition(typed.second)
  return first && second && rangeBetween(first, second)
}

/** The typed range when it is complete and differs from the file. */
function draftOf(typed: Typed, config: Config | null): Range | null {
  if (!config) return null
  const values = valuesOf(config)
  const range = rangeOf(typed)
  if (!range || sameJson(typed, textsOf(values))) return null
  return sameJson(range, { min: values.first, max: values.second }) ? null : range
}

/** Whether a change of the file discards typed text. */
function discards(typed: Typed, before: Values, values: Values): boolean {
  if (sameJson(typed, textsOf(before))) return false
  // After Apply the file holds what was typed. Anything else came from outside this form.
  const range = rangeOf(typed)
  const applied = range && sameJson([range.min, range.max], [values.first, values.second])
  return !(applied && sameJson(readPosition(typed.offset), values.offset))
}

/**
 * The typed state of the range panel. Starts over when the file's values change. `config` is null
 * while the file is unreadable.
 */
export function useRangeForm(config: Config | null, edit: PanelProps["edit"]) {
  const t = useTranslations("MicrotimingPlayground.editor")
  const problemText = useProblemText()
  const values = { ...valuesOf(config ?? {}), unread: config === null }
  const saved = textsOf(values)
  const [seen, setSeen] = useState(values)
  const [typed, setTyped] = useState(saved)
  const [tried, setTried] = useState(false)
  const [dropped, setDropped] = useState(false)
  const [refused, setRefused] = useState<string>()

  if (!sameJson(values, seen)) {
    setSeen(values)
    setTyped(saved)
    setTried(false)
    setRefused(undefined)
    // No panel shows an unreadable file, so entering or leaving that state drops nothing to report.
    setDropped(!values.unread && !seen.unread && discards(typed, seen, values))
  }

  const draft = useMemo(() => draftOf(typed, config), [typed, config])
  const range = rangeOf(typed)
  const offset = readPosition(typed.offset)
  const problem = range && offset && rangeProblem(range, offset)

  function type(part: Part, axis: number, text: string) {
    setTyped((now) => ({ ...now, [part]: now[part].map((old, i) => (i === axis ? text : old)) }))
    setDropped(false)
    setRefused(undefined)
  }
  function cancel() {
    setTyped(saved)
    setTried(false)
    setRefused(undefined)
  }
  function takeWhole(whole: Range) {
    setTyped((now) => ({ ...now, first: whole.min.map(String), second: whole.max.map(String) }))
    setDropped(false)
    setRefused(undefined)
  }
  function errorOf(part: Part, invalid: Invalid | undefined): string | undefined {
    const untouched = sameJson(typed[part], saved[part])
    const value = values[part]
    if (untouched && value !== undefined && !isPosition(value)) {
      return t("fault.value", { value: shown(value) })
    }
    if (tried && !readPosition(typed[part])) return t("range.wholeNumbers")
    return untouched ? invalidAt(invalid, POINTERS[part]) : undefined
  }
  // The form's action runs in a transition, which lands after the reset for a changed file. Mark the
  // attempt only when it writes nothing.
  function apply() {
    if (!range || !offset || problem) return setTried(true)
    const refusal = problemText(attempt(edit, (target) => writeRange(target, range, offset)))
    setRefused(refusal)
    if (refusal) setTried(true)
  }

  return {
    typed,
    dirty: !sameJson(typed, saved),
    draft,
    dropped,
    problem,
    refused,
    type,
    cancel,
    takeWhole,
    apply,
    errorOf,
  }
}

export type RangeForm = ReturnType<typeof useRangeForm>
