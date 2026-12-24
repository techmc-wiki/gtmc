"use client"

import type { ActionFields, Config, EditProblem } from "@gtmc/microtiming/edit"
import type { DoorHalf } from "@gtmc/microtiming/wire"
import { Field, FieldControl, FieldDescription, FieldError, FieldLabel } from "@ui-sdk/react/field"
import { useTranslations } from "next-intl"
import { useEffect, useEffectEvent, useId, useRef, useState } from "react"

import {
  ChoiceField,
  ERROR_CLASS,
  HINT_CLASS,
  LABEL_CLASS,
  shown,
  useProblemText,
} from "@/components/microtiming/editor/fields"
import { Button } from "@/components/ui/shadcn/button"
import { Checkbox } from "@/components/ui/shadcn/checkbox"
import { Input } from "@/components/ui/shadcn/input"
import { actionOn, type ClickableBlock, freeActionName } from "@/lib/microtiming/editor-config"

/** Sends the next clickable block picked in the picture to `done`, until the answer is called. */
export type PickBlock = (done: (block: ClickableBlock) => void) => () => void

export interface ActionFormProps {
  config: Config
  /** The name in the file. Absent for a new action. */
  previous?: string
  /** Null when the file does not name a usable block. */
  block: ClickableBlock | null
  /** Door half and pressed state as in the file. */
  half?: unknown
  cutUnpress?: unknown
  pickBlock: PickBlock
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
  pickBlock,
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
  const choose = useEffectEvent((next: ClickableBlock) => {
    setChoosing(false)
    setBlock({ type: next.type, at: next.at })
    setHalf("both")
    if (next.type !== "button") setStaysPressed(false)
    if (previous === undefined && name === suggested) {
      const free = freeActionName(config, next.type)
      setSuggested(free)
      setName(free)
    }
  })
  useEffect(() => (choosing ? pickBlock((next) => choose(next)) : undefined), [choosing, pickBlock])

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
      <Field invalid={nameError !== undefined} className="space-y-2">
        <FieldLabel className={LABEL_CLASS}>{t("actions.name")}</FieldLabel>
        <FieldControl
          ref={nameInput}
          render={<Input />}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          value={name}
          onChange={(event) => {
            setName(event.currentTarget.value)
            setRefusal(undefined)
          }}
        />
        <FieldDescription className={HINT_CLASS}>
          {t("actions.nameHint")}
          {previous !== undefined && name !== previous && config.nodes !== undefined
            ? ` ${t("actions.renameFlow")}`
            : null}
        </FieldDescription>
        <FieldError match className={ERROR_CLASS}>
          {nameError}
        </FieldError>
      </Field>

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
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" className="min-h-11">
          {t("apply")}
        </Button>
        <Button variant="outline" size="sm" className="min-h-11" onClick={onCancel}>
          {t("cancel")}
        </Button>
      </div>
    </form>
  )
}
