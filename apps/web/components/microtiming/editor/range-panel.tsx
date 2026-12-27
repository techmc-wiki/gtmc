"use client"

import type { Config } from "@gtmc/microtiming/edit"
import { isRecord } from "@gtmc/microtiming/wire"
import { useTranslations } from "next-intl"
import { useId, useMemo, useState } from "react"

import { Detection, type DetectionProps } from "@/components/microtiming/editor/detection"
import {
  Coordinates,
  ERROR_CLASS,
  GroupFault,
  HINT_CLASS,
  PanelInvalid,
  useProblemText,
} from "@/components/microtiming/editor/fields"
import { attempt, type PanelProps, shown } from "@/components/microtiming/editor/panel"
import { Button } from "@/components/ui/shadcn/button"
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

const PARTS = ["first", "second", "offset"] as const
type Part = (typeof PARTS)[number]

const POINTERS: Record<Part, string> = {
  first: "/bounds/min",
  second: "/bounds/max",
  offset: "/placementOffset",
}

function valuesOf({ bounds, placementOffset = NO_OFFSET }: Config): Record<Part, unknown> {
  const { min, max } = isRecord(bounds) ? bounds : {}
  return { first: min, second: max, offset: placementOffset }
}

/** Shows a wrong coordinate as the file has it, and a missing one as empty. */
function typedFrom(value: unknown): string[] {
  if (!Array.isArray(value) || value.length !== 3) return ["", "", ""]
  return value.map((entry: unknown) => JSON.stringify(entry))
}

function textsOf({ first, second, offset }: Record<Part, unknown>) {
  return { first: typedFrom(first), second: typedFrom(second), offset: typedFrom(offset) }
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
  // Memoized so that the draft in the picture stays the same object until the text changes.
  const range = useMemo(() => {
    const first = readPosition(typed.first)
    const second = readPosition(typed.second)
    return first && second && rangeBetween(first, second)
  }, [typed])
  const offset = readPosition(typed.offset)
  const dirty = !sameJson(typed, saved)

  if (!sameJson(values, seen)) {
    setSeen(values)
    setTyped(saved)
    setTried(false)
    setRefused(undefined)
    // After Apply the file holds what was typed. Anything else came from outside this form.
    const applied = range && sameJson([range.min, range.max], [values.first, values.second])
    // No panel shows an unreadable file, so entering or leaving that state drops nothing to report.
    setDropped(
      !values.unread &&
        !seen.unread &&
        !sameJson(typed, textsOf(seen)) &&
        !(applied && sameJson(offset, values.offset)),
    )
  }

  // The typed range when it is complete and differs from the file.
  const draft =
    dirty && range && !sameJson(range, { min: values.first, max: values.second }) ? range : null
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
    dirty,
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

export interface RangePanelProps extends PanelProps, DetectionProps {
  /** The range of the whole schematic, `preview.bounds`. */
  whole: Range
  form: RangeForm
}

export function RangePanel({
  config,
  invalid,
  whole,
  form,
  discovery,
  onDiscover,
  onSelect,
}: RangePanelProps) {
  const t = useTranslations("MicrotimingPlayground.editor")
  const problemId = useId()
  const { dirty, problem, refused } = form
  const broken = config.bounds !== undefined && !isRecord(config.bounds)
  // About the range as a whole. A refused edit outranks what the typed values say.
  const general =
    refused ??
    (problem ? t(`range.problems.${problem}`) : undefined) ??
    (!dirty && invalid?.pointer === "/bounds" ? invalid.message : undefined)

  return (
    <section aria-label={t("range.title")} className="space-y-6">
      <PanelInvalid
        invalid={invalid}
        places={[
          "/bounds/min",
          "/bounds/max",
          "/placementOffset",
          ...(invalid?.pointer === "/bounds" ? ["/bounds"] : []),
        ]}
      />
      <p className={HINT_CLASS}>{t("range.hint")}</p>
      {broken ? <GroupFault path="/bounds" value={config.bounds} expected="group" /> : null}
      {config.bounds === undefined ? <p className={ERROR_CLASS}>{t("range.missing")}</p> : null}
      <form
        noValidate
        data-unapplied={dirty || undefined}
        className="space-y-6"
        action={form.apply}>
        {PARTS.map((part) => (
          <Coordinates
            key={part}
            legend={t(`range.${part}`)}
            hint={part === "offset" ? t("range.offsetHint") : undefined}
            texts={broken ? ["", "", ""] : form.typed[part]}
            disabled={broken}
            error={broken ? undefined : form.errorOf(part, invalid)}
            describedBy={general ? problemId : undefined}
            onType={(axis, text) => form.type(part, axis, text)}
          />
        ))}
        {general && !broken ? (
          <p id={problemId} role="alert" className={ERROR_CLASS}>
            {general}
          </p>
        ) : null}
        <output className="type-ui text-warning block empty:hidden">
          {form.dropped ? t("range.dropped") : null}
        </output>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" size="sm" className="min-h-11" disabled={broken}>
            {t("apply")}
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="min-h-11"
            disabled={!dirty}
            onClick={form.cancel}>
            {t("cancel")}
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="min-h-11"
            disabled={broken}
            onClick={() => form.takeWhole(whole)}>
            {t("range.whole")}
          </Button>
        </div>
      </form>
      <RedetectOffer
        initialBounds={config.bounds}
        bounds={config.bounds}
        hidden={broken}
        discovery={discovery}
        onDiscover={onDiscover}
        onSelect={onSelect}
      />
    </section>
  )
}

/** Offers detection again once the bounds differ from those the panel opened with. */
function RedetectOffer({
  initialBounds,
  bounds,
  hidden,
  discovery,
  onDiscover,
  onSelect,
}: DetectionProps & { initialBounds: unknown; bounds: unknown; hidden: boolean }) {
  const t = useTranslations("MicrotimingPlayground.editor")
  const [opened] = useState(initialBounds)
  const [askedFor, setAskedFor] = useState<unknown>()
  if (hidden || sameJson(bounds, opened)) return null
  return (
    <div className="space-y-3 border-t pt-4">
      <p className="type-ui">{t("range.changed")}</p>
      <Detection
        discovery={discovery}
        showResult={askedFor !== undefined && sameJson(askedFor, bounds)}
        onDiscover={() => {
          setAskedFor(bounds)
          onDiscover()
        }}
        onSelect={onSelect}
      />
    </div>
  )
}
