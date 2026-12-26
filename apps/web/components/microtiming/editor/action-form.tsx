"use client"

import type { ActionFields, Config, EditProblem } from "@gtmc/microtiming/edit"
import { Field, FieldDescription, FieldLabel } from "@ui-sdk/react/field"
import { useTranslations } from "next-intl"
import { type ComponentProps, useEffect, useId, useRef, useState } from "react"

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
  const nameInput = useRef<HTMLInputElement>(null)
  const { name, setName, followBlock } = useActionName(config, previous, opened)
  const [refusal, setRefusal] = useState<EditProblem>()
  const [tried, setTried] = useState(false)

  useEffect(() => nameInput.current?.focus(), [])
  const { block, half, setHalf, staysPressed, setStaysPressed, choosing, setChoosing } =
    useBlockChoice(opened, openedHalf, cutUnpress, pickInPicture, followBlock)

  const user = block ? actionOn(config, block, previous) : undefined

  function apply() {
    setTried(true)
    const fields = actionFields(block, user, half, staysPressed)
    if (!fields) return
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
      <NameField
        ref={nameInput}
        config={config}
        previous={previous}
        value={name}
        refusal={refusal}
        onChange={(text) => {
          setName(text)
          setRefusal(undefined)
        }}
      />
      <BlockField
        block={block}
        user={user}
        tried={tried}
        choosing={choosing}
        onToggle={() => setChoosing((active) => !active)}
      />
      {block?.type === "door" ? (
        <HalfField half={half} openedHalf={openedHalf} onChange={setHalf} />
      ) : null}
      {block?.type === "button" ? (
        <StaysPressedField checked={staysPressed} onChange={setStaysPressed} />
      ) : null}
      <FormRefusal refusal={refusal} />
      <FormButtons onCancel={onCancel} />
    </form>
  )
}

/** A new action's suggested name follows the picked block until the user types their own. */
function useActionName(
  config: Config,
  previous: string | undefined,
  initialBlock: ClickableBlock | null,
) {
  const [suggested, setSuggested] = useState(() =>
    previous === undefined && initialBlock ? freeActionName(config, initialBlock.type) : "",
  )
  const [name, setName] = useState(previous ?? suggested)

  function followBlock(type: ClickableBlock["type"]) {
    if (previous !== undefined || name !== suggested) return
    const free = freeActionName(config, type)
    setSuggested(free)
    setName(free)
  }

  return { name, setName, followBlock }
}

/** The block and its settings, which picking in the picture changes together. */
function useBlockChoice(
  initialBlock: ClickableBlock | null,
  initialHalf: unknown,
  initialCutUnpress: unknown,
  pickInPicture: PickInPicture,
  onPicked: (type: ClickableBlock["type"]) => void,
) {
  const [block, setBlock] = useState(initialBlock)
  const [half, setHalf] = useState<Half | null>(
    initialHalf === undefined ? "both" : (HALVES.find((known) => known === initialHalf) ?? null),
  )
  const [staysPressed, setStaysPressed] = useState(initialCutUnpress === true)
  const [choosing, setChoosing] = useState(false)

  usePick(
    pickInPicture,
    choosing ? "action" : null,
    (hit) => {
      if (hit.kind !== "action") return
      setChoosing(false)
      setBlock({ type: hit.type, at: hit.at })
      setHalf("both")
      if (hit.type !== "button") setStaysPressed(false)
      onPicked(hit.type)
    },
    () => setChoosing(false),
  )

  return { block, half, setHalf, staysPressed, setStaysPressed, choosing, setChoosing }
}

/** Nothing while the form cannot be applied. */
function actionFields(
  block: ClickableBlock | null,
  user: string | undefined,
  half: Half | null,
  staysPressed: boolean,
): ActionFields | undefined {
  if (!block || user !== undefined) return undefined
  const { type, at } = block
  if (type === "button") return staysPressed ? { type, at, cutUnpress: true } : { type, at }
  if (type === "door") return doorFields(at, half)
  return { type, at }
}

function doorFields(at: ClickableBlock["at"], half: Half | null): ActionFields | undefined {
  if (half === null) return undefined
  return half === "both" ? { type: "door", at } : { type: "door", at, half }
}

function NameField({
  ref,
  config,
  previous,
  value,
  refusal,
  onChange,
}: {
  ref: ComponentProps<typeof TextField>["ref"]
  config: Config
  previous: string | undefined
  value: string
  refusal: EditProblem | undefined
  onChange: (text: string) => void
}) {
  const t = useTranslations("MicrotimingPlayground.editor")
  const problemText = useProblemText()
  const renamesFlow = previous !== undefined && value !== previous && config.nodes !== undefined

  return (
    <TextField
      ref={ref}
      label={t("actions.name")}
      hint={t("actions.nameHint") + (renamesFlow ? ` ${t("actions.renameFlow")}` : "")}
      value={value}
      error={refusal && "id" in refusal ? problemText(refusal) : undefined}
      onChange={onChange}
    />
  )
}

function BlockField({
  block,
  user,
  tried,
  choosing,
  onToggle,
}: {
  block: ClickableBlock | null
  /** The other action already on this block. */
  user: string | undefined
  tried: boolean
  choosing: boolean
  onToggle: () => void
}) {
  const t = useTranslations("MicrotimingPlayground.editor")
  const errorId = useId()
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
        onClick={onToggle}>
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

function HalfField({
  half,
  openedHalf,
  onChange,
}: {
  half: Half | null
  openedHalf: unknown
  onChange: (half: Half) => void
}) {
  const t = useTranslations("MicrotimingPlayground.editor")

  return (
    <ChoiceField
      label={t("actions.half")}
      options={HALVES.map((value) => ({ value, label: t(`actions.halves.${value}`) }))}
      value={half}
      placeholder={half === null ? shown(openedHalf) : undefined}
      error={half === null ? t("fault.value", { value: shown(openedHalf) }) : undefined}
      onChange={onChange}
    />
  )
}

function StaysPressedField({
  checked,
  onChange,
}: {
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  const t = useTranslations("MicrotimingPlayground.editor")

  return (
    <Field className="flex gap-3">
      <Checkbox
        className="mt-3.5"
        checked={checked}
        onCheckedChange={(on) => onChange(on === true)}
      />
      <div className="min-w-0 flex-1">
        <FieldLabel className={`${LABEL_CLASS} flex min-h-11 items-center`}>
          {t("actions.staysPressed")}
        </FieldLabel>
        <FieldDescription className={HINT_CLASS}>{t("actions.staysPressedHint")}</FieldDescription>
      </div>
    </Field>
  )
}

/** A refusal about the name is shown on the name field instead. */
function FormRefusal({ refusal }: { refusal: EditProblem | undefined }) {
  const problemText = useProblemText()
  if (!refusal || "id" in refusal) return null

  return (
    <p role="alert" className={ERROR_CLASS}>
      {problemText(refusal)}
    </p>
  )
}
