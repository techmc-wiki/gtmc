"use client"

import type { ActionFields, Config, EditProblem } from "@gtmc/microtiming/edit"
import { Field, FieldDescription, FieldLabel } from "@ui-sdk/react/field"
import { useTranslations } from "next-intl"
import { useEffect, useId, useRef, useState } from "react"

import {
  ChoiceField,
  ERROR_CLASS,
  FormButtons,
  HINT_CLASS,
  LABEL_CLASS,
  TextField,
  useProblemText,
} from "@/components/microtiming/editor/fields"
import { shown } from "@/components/microtiming/editor/panel"
import { type PickInPicture, usePick } from "@/components/microtiming/editor/use-pick"
import { Button } from "@/components/ui/shadcn/button"
import { Checkbox } from "@/components/ui/shadcn/checkbox"
import {
  type ClickableBlock,
  freeActionName,
  rivalOf,
  sameJson,
} from "@/lib/microtiming/editor-config"

export interface ActionFormProps {
  config: Config
  /** Every clickable block of the schematic. */
  blocks: readonly ClickableBlock[]
  /** The name in the file. Absent for a new action. */
  previous?: string
  /** Null when the file does not name a usable block. */
  block: ClickableBlock | null
  /** Door half and pressed state as in the file. */
  half?: unknown
  cutUnpress?: unknown
  pickInPicture: PickInPicture
  onApply: (name: string, fields: ActionFields) => EditProblem | undefined
  onCancel: () => void
}

const HALVES = ["both", "lower", "upper"] as const
type Half = (typeof HALVES)[number]

/** What the form writes. Only a button stays pressed, and only a door has halves. */
function fieldsOf({ type, at }: ClickableBlock, half: Half, staysPressed: boolean): ActionFields {
  if (type === "button") return staysPressed ? { type, at, cutUnpress: true } : { type, at }
  if (type === "door") return half === "both" ? { type, at } : { type, at, half }
  return { type, at }
}

/** A form for one action. Nothing is written before Apply. */
export function ActionForm({
  config,
  blocks,
  previous,
  block: opened,
  half: openedHalf,
  cutUnpress,
  pickInPicture,
  onApply,
  onCancel,
}: ActionFormProps) {
  const t = useTranslations("MicrotimingPlayground.editor")
  const problemText = useProblemText()
  const nameInput = useRef<HTMLInputElement>(null)
  const [block, setBlock] = useState(opened)
  const [suggested, setSuggested] = useState(() =>
    previous === undefined && opened ? freeActionName(config, opened.type) : "",
  )
  const [name, setName] = useState(previous ?? suggested)
  const openedChoice: Half | null =
    openedHalf === undefined ? "both" : (HALVES.find((known) => known === openedHalf) ?? null)
  const [half, setHalf] = useState(openedChoice)
  const [staysPressed, setStaysPressed] = useState(cutUnpress === true)
  const [refusal, setRefusal] = useState<EditProblem>()
  const [tried, setTried] = useState(false)

  useEffect(() => nameInput.current?.focus(), [])

  // What the file already says stands. Only another block or half can take a click from others.
  const kept = previous !== undefined && sameJson(block, opened) && half === openedChoice
  const fields = block && fieldsOf(block, half ?? "both", staysPressed)
  const user = fields && !kept ? rivalOf(config, blocks, fields, previous) : undefined
  const unknownHalf = half === null ? shown(openedHalf) : undefined
  const nameRefused = refusal !== undefined && "id" in refusal
  const renamesFlow = previous !== undefined && name !== previous && config.nodes !== undefined

  function pick(picked: ClickableBlock) {
    setBlock(picked)
    setHalf("both")
    if (picked.type !== "button") setStaysPressed(false)
    // A new action's suggested name follows the picked block until the user types their own.
    if (previous !== undefined || name !== suggested) return
    const free = freeActionName(config, picked.type)
    setSuggested(free)
    setName(free)
  }

  function apply() {
    setTried(true)
    if (!fields || user !== undefined || (fields.type === "door" && half === null)) return
    const problem = onApply(name, fields)
    setRefusal(problem)
    if (problem && "id" in problem) nameInput.current?.focus()
  }

  return (
    <form
      noValidate
      data-unapplied
      className="border-border-strong space-y-4 border-s-2 py-2 ps-4"
      onSubmit={(event) => {
        event.preventDefault()
        apply()
      }}>
      <TextField
        ref={nameInput}
        label={t("actions.name")}
        hint={t("actions.nameHint") + (renamesFlow ? ` ${t("actions.renameFlow")}` : "")}
        value={name}
        error={nameRefused ? problemText(refusal) : undefined}
        onChange={(text) => {
          setName(text)
          setRefusal(undefined)
        }}
      />
      <BlockField
        block={block}
        user={user}
        tried={tried}
        pickInPicture={pickInPicture}
        onPick={pick}
      />
      {block?.type === "door" ? (
        <ChoiceField
          label={t("actions.half")}
          options={HALVES.map((value) => ({ value, label: t(`actions.halves.${value}`) }))}
          value={half}
          placeholder={unknownHalf}
          error={unknownHalf && t("fault.value", { value: unknownHalf })}
          onChange={setHalf}
        />
      ) : null}
      {block?.type === "button" ? (
        <Field className="flex gap-3">
          <Checkbox
            className="mt-3.5"
            checked={staysPressed}
            onCheckedChange={(on) => setStaysPressed(on === true)}
          />
          <div className="min-w-0 flex-1">
            <FieldLabel className={`${LABEL_CLASS} flex min-h-11 items-center`}>
              {t("actions.staysPressed")}
            </FieldLabel>
            <FieldDescription className={HINT_CLASS}>
              {t("actions.staysPressedHint")}
            </FieldDescription>
          </div>
        </Field>
      ) : null}
      {/* A refusal about the name is shown on the name field instead. */}
      {refusal && !nameRefused ? (
        <p role="alert" className={ERROR_CLASS}>
          {problemText(refusal)}
        </p>
      ) : null}
      <FormButtons onCancel={onCancel} />
    </form>
  )
}

/** The block, and choosing another one in the picture. */
function BlockField({
  block,
  user,
  tried,
  pickInPicture,
  onPick,
}: {
  block: ClickableBlock | null
  /** The other action already on this block. */
  user: string | undefined
  tried: boolean
  pickInPicture: PickInPicture
  onPick: (block: ClickableBlock) => void
}) {
  const t = useTranslations("MicrotimingPlayground.editor")
  const errorId = useId()
  const [choosing, setChoosing] = useState(false)
  usePick(
    pickInPicture,
    choosing ? "action" : null,
    (hit) => {
      if (hit.kind !== "action") return
      setChoosing(false)
      onPick({ type: hit.type, at: hit.at })
    },
    () => setChoosing(false),
  )
  const problem = block
    ? user !== undefined && t("actions.used", { name: user })
    : tried && t("actions.noBlock")

  return (
    <fieldset className="min-w-0 space-y-2">
      <legend className={LABEL_CLASS}>{t("actions.block")}</legend>
      <output className="type-ui block pt-2">
        {choosing
          ? t("actions.choosing")
          : block
            ? t("detection.blockAt", { type: block.type, at: block.at.join(", ") })
            : t("actions.blockUnknown")}
      </output>
      <Button
        variant="outline"
        size="sm"
        className="min-h-11"
        aria-describedby={problem ? errorId : undefined}
        onClick={() => setChoosing((active) => !active)}>
        {choosing ? t("actions.stopChoosing") : t("actions.choose")}
      </Button>
      {problem ? (
        <p id={errorId} className={ERROR_CLASS}>
          {problem}
        </p>
      ) : null}
    </fieldset>
  )
}
