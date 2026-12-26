"use client"

import type { Config } from "@gtmc/microtiming/edit"
import { isRecord, type Pos } from "@gtmc/microtiming/wire"
import { Plus } from "lucide-react"
import { useTranslations } from "next-intl"
import { useState } from "react"

import { BotForm } from "@/components/microtiming/editor/bot-form"
import { EntryRow, FormNotice, useEntryFocus } from "@/components/microtiming/editor/entries"
import {
  ERROR_CLASS,
  GroupFault,
  HINT_CLASS,
  PanelInvalid,
  useProblemText,
} from "@/components/microtiming/editor/fields"
import { attempt, type PanelProps, shown } from "@/components/microtiming/editor/panel"
import type { Forms } from "@/components/microtiming/editor/use-forms"
import type { PickInPicture } from "@/components/microtiming/editor/use-pick"
import { Button } from "@/components/ui/shadcn/button"
import {
  BOT_BLOCKS,
  type BotFault,
  type BotFields,
  freeBotName,
  invalidAt,
  type ReadBot,
  readBot,
  removeBot,
  runMode,
  writeBot,
} from "@/lib/microtiming/editor-config"
import type { PlaygroundDocument } from "@/lib/microtiming/playground"

export interface BotsPanelProps extends PanelProps {
  /** `preview.cells`, for the properties of the blocks in conditions. */
  cells: PlaygroundDocument["preview"]["cells"]
  forms: Forms
  pickInPicture: PickInPicture
  /** Selects a block in the picture. */
  onSelect: (at: Pos) => void
}

const NEW_BOT: ReadBot = {
  block: BOT_BLOCKS.oak_sapling,
  at: [],
  use: { kind: "continuous" },
  stage: "entity",
  when: [],
  delay: 0,
}

const LABELS: Record<BotFault["field"], string> = {
  block: "block",
  at: "places",
  use: "use",
  stage: "stage",
  when: "conditions",
  delay: "delay",
}

/** The path of a bot as the simulator writes it. */
const pointerOf = (id: string) => `/bots/${id.replaceAll("~", "~0").replaceAll("/", "~1")}`

export function BotsPanel({
  config,
  edit,
  invalid,
  cells,
  forms,
  pickInPicture,
  onSelect,
}: BotsPanelProps) {
  const t = useTranslations("MicrotimingPlayground.editor")
  const problemText = useProblemText()
  const [root, setFocus] = useEntryFocus()
  const [refused, setRefused] = useState<string>()
  const { form } = forms

  const broken = config.bots !== undefined && !isRecord(config.bots)
  const bots: Config = isRecord(config.bots) ? config.bots : {}
  const ids = Object.keys(bots)

  function close(id?: string) {
    forms.close()
    setFocus(id)
  }
  function remove(id: string) {
    const problem = attempt(edit, (draft) => removeBot(draft, id))
    setRefused(problemText(problem))
    if (problem) return
    if (form?.panel === "bots" && form.id === id) forms.close()
    setFocus()
  }
  /** What the open form takes besides the entry it edits, which a new bot lacks. */
  const formProps = (places: Pos[], previous?: string) => ({
    config,
    cells,
    places,
    pickInPicture,
    onSelect,
    onPlaces: forms.setPlaces,
    onApply: (name: string, fields: BotFields) => {
      const problem = attempt(edit, (draft) => writeBot(draft, previous, name, fields))
      if (!problem) close(name)
      return problem
    },
    onCancel: () => close(previous),
  })

  function summaryOf({ block, at, use }: ReadBot): string {
    const id = block.replaceAll(/^minecraft:|\[.*$/g, "")
    return [
      t.has(`bots.blocks.${id}`) && id !== "other" ? t(`bots.blocks.${id}`) : id,
      use?.kind === "interval"
        ? t("bots.every", { ticks: use.ticks })
        : use && t(`bots.uses.${use.kind}`),
      at.length ? t("bots.placeCount", { count: at.length, at: at[0]!.join(", ") }) : null,
    ]
      .filter(Boolean)
      .join(t("separator"))
  }
  function faultText({ field, value }: BotFault) {
    const label = t(`bots.${LABELS[field]}`)
    return value === undefined
      ? t("fault.missing", { label })
      : t("fault.named", { label, value: shown(value) })
  }

  return (
    <section ref={root} tabIndex={-1} aria-label={t("bots.title")} className="focus-ring space-y-4">
      <PanelInvalid invalid={invalid} places={broken ? ["/bots"] : ids.map(pointerOf)} />
      <p className={HINT_CLASS}>{t("bots.hint")}</p>
      {broken ? <GroupFault path="/bots" value={config.bots} expected="group" /> : null}
      <FormNotice panel="bots" forms={forms} />
      {ids.length && runMode(config) !== "live" ? (
        <p className="border-warning/40 bg-warning/10 type-ui border p-3">{t("bots.settle")}</p>
      ) : null}
      {refused ? (
        <p role="alert" className={ERROR_CLASS}>
          {refused}
        </p>
      ) : null}
      {ids.length ? (
        <ul className="divide-border divide-y border-y">
          {ids.map((id) => {
            const entry = bots[id]
            const read = isRecord(entry) ? readBot(entry) : null
            const faults = read
              ? [...new Set(read.faults.map(faultText))]
              : [t("fault.value", { value: shown(entry) })]
            const failing = faults.length ? undefined : invalidAt(invalid, pointerOf(id))
            const place = read?.fields.at[0]
            return (
              <EntryRow
                key={id}
                id={id}
                summary={read ? summaryOf(read.fields) : ""}
                faults={failing ? [failing] : faults}
                locked={form !== null}
                onSelect={place && (() => onSelect(place))}
                onEdit={read ? () => forms.edit("bots", id) : undefined}
                onRemove={() => remove(id)}>
                {read && form?.panel === "bots" && form.id === id ? (
                  <BotForm
                    {...formProps(form.places, id)}
                    name={id}
                    fields={read.fields}
                    faulty={read.faults.length > 0}
                    invalidAt={(path) => invalidAt(invalid, `${pointerOf(id)}/${path}`)}
                  />
                ) : null}
              </EntryRow>
            )
          })}
        </ul>
      ) : null}
      {form?.panel === "bots" && form.id === undefined ? (
        <BotForm
          {...formProps(form.places)}
          name={freeBotName(config)}
          fields={NEW_BOT}
          faulty={false}
          invalidAt={() => undefined}
        />
      ) : (
        <Button
          variant="outline"
          className="min-h-11"
          disabled={broken || form !== null}
          onClick={() => {
            setRefused(undefined)
            forms.open({ panel: "bots" })
          }}>
          <Plus aria-hidden />
          {t("bots.add")}
        </Button>
      )}
    </section>
  )
}
