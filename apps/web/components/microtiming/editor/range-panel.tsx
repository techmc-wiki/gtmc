"use client"

import type { Config } from "@gtmc/microtiming/edit"
import { isRecord } from "@gtmc/microtiming/wire"
import { useTranslations } from "next-intl"
import { useId, useState } from "react"

import { Detection, type DetectionProps } from "@/components/microtiming/editor/detection"
import {
  Coordinates,
  ERROR_CLASS,
  GroupFault,
  HINT_CLASS,
  PanelInvalid,
} from "@/components/microtiming/editor/fields"
import type { PanelProps } from "@/components/microtiming/editor/panel"
import { PARTS, type RangeForm } from "@/components/microtiming/editor/use-range-form"
import { Button } from "@/components/ui/shadcn/button"
import { type Range, sameJson } from "@/lib/microtiming/editor-config"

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
  const broken = config.bounds !== undefined && !isRecord(config.bounds)

  return (
    <section aria-label={t("range.title")} className="space-y-6">
      <RangeInvalid invalid={invalid} />
      <p className={HINT_CLASS}>{t("range.hint")}</p>
      <BoundsFault bounds={config.bounds} />
      <RangeEntry form={form} invalid={invalid} whole={whole} broken={broken} />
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

function RangeInvalid({ invalid }: Pick<PanelProps, "invalid">) {
  const places = ["/bounds/min", "/bounds/max", "/placementOffset"]
  if (invalid?.pointer === "/bounds") places.push("/bounds")
  return <PanelInvalid invalid={invalid} places={places} />
}

/** Says why the file gives no bounds. */
function BoundsFault({ bounds }: { bounds: Config["bounds"] }) {
  const t = useTranslations("MicrotimingPlayground.editor")
  if (bounds === undefined) return <p className={ERROR_CLASS}>{t("range.missing")}</p>
  if (isRecord(bounds)) return null
  return <GroupFault path="/bounds" value={bounds} expected="group" />
}

/** The message about the range as a whole. A refused edit outranks what the typed values say. */
function useGeneralProblem(
  { dirty, problem, refused }: RangeForm,
  invalid: PanelProps["invalid"],
): string | undefined {
  const t = useTranslations("MicrotimingPlayground.editor")
  if (refused !== undefined) return refused
  if (problem) return t(`range.problems.${problem}`)
  if (dirty || invalid?.pointer !== "/bounds") return undefined
  return invalid.message
}

interface RangeEntryProps extends Pick<PanelProps, "invalid"> {
  form: RangeForm
  whole: Range
  /** The file's bounds are not a group, so there is nothing to type into. */
  broken: boolean
}

function RangeEntry({ form, invalid, whole, broken }: RangeEntryProps) {
  const t = useTranslations("MicrotimingPlayground.editor")
  const problemId = useId()
  const { dirty } = form
  const general = useGeneralProblem(form, invalid)

  return (
    <form noValidate data-unapplied={dirty || undefined} className="space-y-6" action={form.apply}>
      <RangeFields
        form={form}
        invalid={invalid}
        broken={broken}
        describedBy={general ? problemId : undefined}
      />
      {general && !broken ? (
        <p id={problemId} role="alert" className={ERROR_CLASS}>
          {general}
        </p>
      ) : null}
      <output className="type-ui text-warning block empty:hidden">
        {form.dropped ? t("range.dropped") : null}
      </output>
      <RangeButtons form={form} whole={whole} broken={broken} />
    </form>
  )
}

function RangeFields({
  form,
  invalid,
  broken,
  describedBy,
}: Omit<RangeEntryProps, "whole"> & { describedBy: string | undefined }) {
  const t = useTranslations("MicrotimingPlayground.editor")
  return PARTS.map((part) => (
    <Coordinates
      key={part}
      legend={t(`range.${part}`)}
      hint={part === "offset" ? t("range.offsetHint") : undefined}
      texts={broken ? ["", "", ""] : form.typed[part]}
      disabled={broken}
      error={broken ? undefined : form.errorOf(part, invalid)}
      describedBy={describedBy}
      onType={(axis, text) => form.type(part, axis, text)}
    />
  ))
}

function RangeButtons({ form, whole, broken }: Omit<RangeEntryProps, "invalid">) {
  const t = useTranslations("MicrotimingPlayground.editor")
  return (
    <div className="flex flex-wrap gap-2">
      <Button type="submit" size="sm" className="min-h-11" disabled={broken}>
        {t("apply")}
      </Button>
      <Button
        variant="outline"
        size="sm"
        className="min-h-11"
        disabled={!form.dirty}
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
