"use client"

import type { ActionFields, Config, EditProblem } from "@gtmc/microtiming/edit"
import type { DoorHalf } from "@gtmc/microtiming/wire"
import { Field, FieldDescription, FieldLabel } from "@ui-sdk/react/field"
import { useTranslations } from "next-intl"
import { useEffect, useId, useRef, useState } from "react"

import {
  ChoiceField,
  ERROR_CLASS,
  FormButtons,
  HINT_CLASS,
  LABEL_CLASS,
  shown,
  TextField,
  useProblemText,
} from "@/components/microtiming/editor/fields"
import { type PickInPicture, usePick } from "@/components/microtiming/editor/use-pick"
import { Button } from "@/components/ui/shadcn/button"
import { Checkbox } from "@/components/ui/shadcn/checkbox"
import { actionOn, type ClickableBlock, freeActionName } from "@/lib/microtiming/editor-config"

export interface ActionFormProps {
  config: Config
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

/** A form for one action. Nothing is written before Apply. */
export function ActionForm({
  config,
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
  const blockError = useId()
  const nameInput = useRef<HTMLInputElement>(null)
  const [block, setBlock] = useState(opened)
  const [suggested, setSuggested] = useState(() =>
    previous === undefined && opened ? freeActionName(config, opened.type) : "",
  )
  const [name, setName] = useState(previous ?? suggested)
  const [half, setHalf] = useState<Half | null>(
    openedHalf === undefined ? "both" : (HALVES.find((known) => known === openedHalf) ?? null),
  )
  const [staysPressed, setStaysPressed] = useState(cutUnpress === true)
  const [choosing, setChoosing] = useState(false)
  const [refusal, setRefusal] = useState<EditProblem>()
  const [tried, setTried] = useState(false)

  useEffect(() => nameInput.current?.focus(), [])
  usePick(
    pickInPicture,
    choosing ? "action" : null,
    (hit) => {
      if (hit.kind !== "action") return
      setChoosing(false)
      setBlock({ type: hit.type, at: hit.at })
      setHalf("both")
      if (hit.type !== "button") setStaysPressed(false)
      if (previous === undefined && name === suggested) {
        const free = freeActionName(config, hit.type)
        setSuggested(free)
        setName(free)
      }
    },
    () => setChoosing(false),
  )

  const user = block ? actionOn(config, block, previous) : undefined
  const blockProblem = block
    ? user !== undefined && t("actions.used", { name: user })
    : tried && t("actions.noBlock")
  const halfProblem = block?.type === "door" && half === null
  const nameRefused = refusal !== undefined && "id" in refusal
  const nameError = nameRefused ? problemText(refusal) : undefined

  function apply() {
    setTried(true)
    if (!block || user !== undefined || halfProblem) return
    const { type, at } = block
    let fields: ActionFields
    if (type === "button") fields = staysPressed ? { type, at, cutUnpress: true } : { type, at }
    else if (type === "door") {
      const only: DoorHalf | undefined = half === "both" || half === null ? undefined : half
      fields = only ? { type, at, half: only } : { type, at }
    } else fields = { type, at }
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
        hint={
          t("actions.nameHint") +
          (previous !== undefined && name !== previous && config.nodes !== undefined
            ? ` ${t("actions.renameFlow")}`
            : "")
        }
        value={name}
        error={nameError}
        onChange={(text) => {
          setName(text)
          setRefusal(undefined)
        }}
      />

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
          aria-describedby={blockProblem ? blockError : undefined}
          onClick={() => setChoosing((active) => !active)}>
          {choosing ? t("actions.stopChoosing") : t("actions.choose")}
        </Button>
        {blockProblem ? (
          <p id={blockError} className={ERROR_CLASS}>
            {blockProblem}
          </p>
        ) : null}
      </fieldset>

      {block?.type === "door" ? (
        <ChoiceField
          label={t("actions.half")}
          options={HALVES.map((value) => ({ value, label: t(`actions.halves.${value}`) }))}
          value={half}
          placeholder={half === null ? shown(openedHalf) : undefined}
          error={halfProblem ? t("fault.value", { value: shown(openedHalf) }) : undefined}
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

      {refusal && !nameRefused ? (
        <p role="alert" className={ERROR_CLASS}>
          {problemText(refusal)}
        </p>
      ) : null}
      <FormButtons onCancel={onCancel} />
    </form>
  )
}
