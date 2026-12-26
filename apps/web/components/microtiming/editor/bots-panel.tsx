"use client"

import type { Config } from "@gtmc/microtiming/edit"
import { isRecord, type Pos } from "@gtmc/microtiming/wire"
import { Plus } from "lucide-react"
import { useTranslations } from "next-intl"
import { useState } from "react"

import { BotForm, type BotFormProps } from "@/components/microtiming/editor/bot-form"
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

/** What a bot form takes besides the entry it edits. */
type SharedFormProps = Omit<BotFormProps, "name" | "fields" | "faulty" | "invalidAt">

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

/** Reads a bot of the file, sums it up and names what is wrong with it. */
function useDescribeBot() {
  const t = useTranslations("MicrotimingPlayground.editor")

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

  return (entry: unknown) => {
    if (!isRecord(entry)) {
      return { read: null, summary: "", faults: [t("fault.value", { value: shown(entry) })] }
    }
    const read = readBot(entry)
    const faults = [...new Set(read.faults.map(faultText))]
    return { read, summary: summaryOf(read.fields), faults }
  }
}

/** One bot of the file, with its form while that is open. */
function BotRow({
  id,
  entry,
  invalid,
  locked,
  formProps,
  onSelect,
  onEdit,
  onRemove,
}: {
  id: string
  entry: unknown
  invalid: PanelProps["invalid"]
  /** A form is open. */
  locked: boolean
  /** Null unless the form of this bot is open. */
  formProps: SharedFormProps | null
  onSelect: (at: Pos) => void
  onEdit: () => void
  onRemove: () => void
}) {
  const describe = useDescribeBot()
  const { read, summary, faults } = describe(entry)
  const failing = faults.length ? undefined : invalidAt(invalid, pointerOf(id))
  const place = read?.fields.at[0]
  return (
    <EntryRow
      id={id}
      summary={summary}
      faults={failing ? [failing] : faults}
      locked={locked}
      onSelect={place && (() => onSelect(place))}
      onEdit={read ? onEdit : undefined}
      onRemove={onRemove}>
      {read && formProps ? (
        <BotForm
          {...formProps}
          name={id}
          fields={read.fields}
          faulty={read.faults.length > 0}
          invalidAt={(path) => invalidAt(invalid, `${pointerOf(id)}/${path}`)}
        />
      ) : null}
    </EntryRow>
  )
}

/** The form of a new bot, or else the button that opens it. */
function NewBot({
  formProps,
  broken,
  locked,
  onAdd,
}: {
  /** Null unless the form of a new bot is open. */
  formProps: SharedFormProps | null
  /** The bots in the file are not a group, so none can be added. */
  broken: boolean
  /** A form is open. */
  locked: boolean
  onAdd: () => void
}) {
  const t = useTranslations("MicrotimingPlayground.editor.bots")
  return formProps ? (
    <BotForm
      {...formProps}
      name={freeBotName(formProps.config)}
      fields={NEW_BOT}
      faulty={false}
      invalidAt={() => undefined}
    />
  ) : (
    <Button variant="outline" className="min-h-11" disabled={broken || locked} onClick={onAdd}>
      <Plus aria-hidden />
      {t("add")}
    </Button>
  )
}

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
  /** The props of the open form if it is the one of `previous`, which a new bot lacks. */
  function formPropsOf(previous?: string): SharedFormProps | null {
    if (form?.panel !== "bots" || form.id !== previous) return null
    return {
      config,
      cells,
      places: form.places,
      pickInPicture,
      onSelect,
      onPlaces: forms.setPlaces,
      onApply: (name, fields) => {
        const problem = attempt(edit, (draft) => writeBot(draft, previous, name, fields))
        if (!problem) close(name)
        return problem
      },
      onCancel: () => close(previous),
    }
  }
  function add() {
    setRefused(undefined)
    forms.open({ panel: "bots" })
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
          {ids.map((id) => (
            <BotRow
              key={id}
              id={id}
              entry={bots[id]}
              invalid={invalid}
              locked={form !== null}
              formProps={formPropsOf(id)}
              onSelect={onSelect}
              onEdit={() => forms.edit("bots", id)}
              onRemove={() => remove(id)}
            />
          ))}
        </ul>
      ) : null}
      <NewBot formProps={formPropsOf()} broken={broken} locked={form !== null} onAdd={add} />
    </section>
  )
}
