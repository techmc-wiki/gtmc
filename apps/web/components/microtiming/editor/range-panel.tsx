"use client"

import type { Config } from "@gtmc/microtiming/edit"
import { isRecord } from "@gtmc/microtiming/wire"
import { useTranslations } from "next-intl"
import { useEffect, useEffectEvent, useId, useState } from "react"

import { Detection, type DetectionProps } from "@/components/microtiming/editor/detection"
import {
  attempt,
  Coordinates,
  ERROR_CLASS,
  GroupFault,
  HINT_CLASS,
  PanelInvalid,
  type PanelProps,
  shown,
  useProblemText,
} from "@/components/microtiming/editor/fields"
import { Button } from "@/components/ui/shadcn/button"
import {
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

export interface RangePanelProps extends PanelProps, DetectionProps {
  /** The range of the whole schematic, `preview.bounds`. */
  whole: Range
  /**
   * The range being typed, for the picture, in the coordinates of the file. Null when it is not
   * complete, equals the file, or the panel goes away.
   */
  onDraft: (range: Range | null) => void
}

const PARTS = ["first", "second", "offset"] as const
type Part = (typeof PARTS)[number]
type Typed = Record<Part, readonly string[]>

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

export function RangePanel({
  config,
  edit,
  invalid,
  whole,
  onDraft,
  discovery,
  onDiscover,
  onSelect,
}: RangePanelProps) {
  const t = useTranslations("MicrotimingPlayground.editor")
  const problemText = useProblemText()
  const problemId = useId()
  const values = valuesOf(config)
  const saved: Typed = {
    first: typedFrom(values.first),
    second: typedFrom(values.second),
    offset: typedFrom(values.offset),
  }
  const [seen, setSeen] = useState(values)
  const [typed, setTyped] = useState(saved)
  const [tried, setTried] = useState(false)
  const [dropped, setDropped] = useState(false)
  const [refused, setRefused] = useState<string>()

  const first = readPosition(typed.first)
  const second = readPosition(typed.second)
  const offset = readPosition(typed.offset)
  const range = first && second && rangeBetween(first, second)
  const dirty = !sameJson(typed, saved)

  if (!sameJson(values, seen)) {
    setSeen(values)
    setTyped(saved)
    setTried(false)
    setRefused(undefined)
    // After Apply the file holds what was typed. Anything else came from outside this form.
    const applied = range && sameJson([range.min, range.max], [values.first, values.second])
    const before = {
      first: typedFrom(seen.first),
      second: typedFrom(seen.second),
      offset: typedFrom(seen.offset),
    }
    setDropped(!sameJson(typed, before) && !(applied && sameJson(offset, values.offset)))
  }

  const draft = dirty && range && !sameJson(range, { min: values.first, max: values.second })
  const draftKey = draft ? JSON.stringify(range) : null
  const report = useEffectEvent((shownRange: Range | null) => onDraft(shownRange))
  useEffect(() => {
    if (draftKey === null) return
    report(JSON.parse(draftKey) as Range)
    return () => report(null)
  }, [draftKey])

  const broken = config.bounds !== undefined && !isRecord(config.bounds)
  const problem = range && offset && rangeProblem(range, offset)
  const general =
    refused ??
    (problem ? t(`range.problems.${problem}`) : undefined) ??
    (dirty ? undefined : invalid?.pointer === "/bounds" ? invalid.message : undefined)

  function type(part: Part, axis: number, text: string) {
    setTyped((now) => ({ ...now, [part]: now[part].map((old, i) => (i === axis ? text : old)) }))
    setDropped(false)
    setRefused(undefined)
  }
  function errorOf(part: Part): string | undefined {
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
      <form noValidate data-unapplied={dirty || undefined} className="space-y-6" action={apply}>
        {PARTS.map((part) => (
          <Coordinates
            key={part}
            legend={t(`range.${part}`)}
            hint={part === "offset" ? t("range.offsetHint") : undefined}
            texts={broken ? ["", "", ""] : typed[part]}
            disabled={broken}
            error={broken ? undefined : errorOf(part)}
            describedBy={general ? problemId : undefined}
            onType={(axis, text) => type(part, axis, text)}
          />
        ))}
        {general && !broken ? (
          <p id={problemId} role="alert" className={ERROR_CLASS}>
            {general}
          </p>
        ) : null}
        <output className="type-ui text-warning block empty:hidden">
          {dropped ? t("range.dropped") : null}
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
            onClick={() => {
              setTyped(saved)
              setTried(false)
              setRefused(undefined)
            }}>
            {t("cancel")}
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="min-h-11"
            disabled={broken}
            onClick={() => {
              setTyped((now) => ({
                ...now,
                first: whole.min.map(String),
                second: whole.max.map(String),
              }))
              setDropped(false)
              setRefused(undefined)
            }}>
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
