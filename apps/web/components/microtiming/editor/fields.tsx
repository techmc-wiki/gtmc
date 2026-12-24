"use client"

import { type Config, EditError, type EditProblem } from "@gtmc/microtiming/edit"
import { Field, FieldControl, FieldDescription, FieldError, FieldLabel } from "@ui-sdk/react/field"
import { useTranslations } from "next-intl"
import { type ComponentProps, type ReactNode, type Ref, useId, useState } from "react"

import { Button } from "@/components/ui/shadcn/button"
import { Checkbox } from "@/components/ui/shadcn/checkbox"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/shadcn/dialog"
import { Input } from "@/components/ui/shadcn/input"
import { Label } from "@/components/ui/shadcn/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/shadcn/select"
import { cn } from "@/lib/cn"
import {
  COORDINATE,
  type Invalid,
  invalidAt,
  type Limits,
  readWhole,
} from "@/lib/microtiming/editor-config"

export interface PanelProps {
  config: Config
  /** One call is one undo step. Throws `EditError` when refused. */
  edit: (change: (draft: Config) => void) => void
  /** The failing field when it belongs to this panel. */
  invalid?: Invalid
}

export const LABEL_CLASS = "type-ui leading-none font-medium"
export const HINT_CLASS = "type-ui text-muted-foreground"
export const ERROR_CLASS = "type-ui text-destructive wrap-anywhere"

/** Makes one undo step, or answers why it was refused. */
export function attempt(
  edit: PanelProps["edit"],
  change: (draft: Config) => void,
): EditProblem | undefined {
  try {
    edit(change)
    return undefined
  } catch (error) {
    if (error instanceof EditError) return error.problem
    throw error
  }
}

export function useProblemText() {
  const t = useTranslations("MicrotimingPlayground.editor.problems")
  return (problem: EditProblem | undefined) => problem && t(problem.code, { ...problem })
}

/** A value from the file as the file writes it, cut to a readable length. */
export function shown(value: unknown): string {
  const text = JSON.stringify(value)
  return text.length > 60 ? `${text.slice(0, 60)}…` : text
}

/** Says that a whole group of settings cannot be read. Its controls are disabled. */
export function GroupFault({
  path,
  value,
  expected,
}: {
  path: string
  value: unknown
  expected: "group" | "list"
}) {
  const t = useTranslations("MicrotimingPlayground.editor.fault")
  return <p className={ERROR_CLASS}>{t(expected, { path, value: shown(value) })}</p>
}

/** The message about a failing field that no control in the panel shows. */
export function PanelInvalid({
  invalid,
  places,
}: {
  invalid: Invalid | undefined
  places: readonly string[]
}) {
  if (!invalid || places.some((place) => invalidAt(invalid, place))) return null
  return (
    <p className={ERROR_CLASS}>
      <code className="mono-label">{invalid.pointer}</code> {invalid.message}
    </p>
  )
}

/** A line of text inside a form. */
export function TextField({
  ref,
  label,
  hint,
  value,
  error,
  numeric = false,
  onChange,
}: {
  ref?: Ref<HTMLInputElement>
  label: ReactNode
  hint?: ReactNode
  value: string
  error?: string
  numeric?: boolean
  onChange: (value: string) => void
}) {
  return (
    <Field invalid={error !== undefined} className="space-y-2">
      <FieldLabel className={LABEL_CLASS}>{label}</FieldLabel>
      <FieldControl
        ref={ref}
        render={<Input />}
        inputMode={numeric ? "numeric" : "text"}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
      />
      {hint ? <FieldDescription className={HINT_CLASS}>{hint}</FieldDescription> : null}
      <FieldError match className={ERROR_CLASS}>
        {error}
      </FieldError>
    </Field>
  )
}

/** A number that is written on its own, on Enter or when the field loses focus. */
export function NumberField({
  label,
  hint,
  limits,
  value,
  disabled = false,
  invalid,
  onCommit,
}: {
  label: ReactNode
  hint?: string
  limits: Limits
  /** As in the file. Undefined shows the usual value. */
  value: unknown
  /** Also for a value inside a group that cannot be read. */
  disabled?: boolean
  invalid?: string
  onCommit: (value: number) => EditProblem | undefined
}) {
  const t = useTranslations("MicrotimingPlayground.editor")
  const problemText = useProblemText()
  const { min, max, usual } = limits
  const current = value === undefined ? usual : value
  const wrong = typeof current !== "number" || readWhole(String(current), limits) === undefined
  const saved = disabled || current === undefined ? "" : JSON.stringify(current)
  const [seen, setSeen] = useState(saved)
  const [text, setText] = useState(saved)
  const [problem, setProblem] = useState<string>()
  if (saved !== seen) {
    setSeen(saved)
    setText(saved)
    setProblem(undefined)
  }

  const allowed =
    usual === undefined
      ? t("number.allowed", { min, max })
      : t("number.allowedUsual", { min, max, usual })
  function commit() {
    if (text === saved) return setProblem(undefined)
    const next = readWhole(text, limits)
    if (next === undefined) return setProblem(allowed)
    if (next === current) {
      setText(saved)
      return setProblem(undefined)
    }
    setProblem(problemText(onCommit(next)))
  }
  const inFile = wrong ? t("fault.value", { value: shown(current) }) : invalid
  const error = disabled ? undefined : (problem ?? (text === saved ? inFile : undefined))

  return (
    <Field invalid={error !== undefined} className="space-y-2">
      <FieldLabel className={LABEL_CLASS}>{label}</FieldLabel>
      <FieldControl
        render={<Input />}
        inputMode={min < 0 ? "text" : "numeric"}
        autoComplete="off"
        value={text}
        disabled={disabled}
        onChange={(event) => setText(event.currentTarget.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") commit()
        }}
      />
      <FieldDescription className={HINT_CLASS}>
        {hint} {allowed}
      </FieldDescription>
      <FieldError match className={ERROR_CLASS}>
        {error}
      </FieldError>
    </Field>
  )
}

/** The refusal of a lone switch or choice, until its value changes. */
function useRefusal(value: unknown) {
  const problemText = useProblemText()
  const [refusal, setRefusal] = useState<{ value: unknown; problem: EditProblem | undefined }>()
  return {
    refused: refusal?.value === value ? problemText(refusal?.problem) : undefined,
    note: (problem: EditProblem | undefined) => setRefusal({ value, problem }),
  }
}

/** A setting that is written as soon as it is switched. */
export function SwitchField({
  label,
  hint,
  value,
  disabled = false,
  invalid,
  onChange,
}: {
  label: ReactNode
  hint?: string
  /** On, off, or whatever else the file has. */
  value: unknown
  disabled?: boolean
  invalid?: string
  onChange: (on: boolean) => EditProblem | undefined
}) {
  const t = useTranslations("MicrotimingPlayground.editor")
  const { refused, note } = useRefusal(value)
  const known = typeof value === "boolean"
  const inFile = known ? invalid : t("fault.value", { value: shown(value) })
  const error = disabled ? undefined : (refused ?? inFile)
  return (
    <Field invalid={error !== undefined} className="flex gap-3">
      <Checkbox
        className="mt-3.5"
        checked={known && !disabled ? value : "indeterminate"}
        disabled={disabled}
        onCheckedChange={(on) => note(onChange(on === true))}
      />
      <div className="min-w-0 flex-1">
        <FieldLabel className={cn(LABEL_CLASS, "flex min-h-11 items-center wrap-anywhere")}>
          {label}
        </FieldLabel>
        {hint ? <FieldDescription className={HINT_CLASS}>{hint}</FieldDescription> : null}
        <FieldError match className={ERROR_CLASS}>
          {error}
        </FieldError>
      </div>
    </Field>
  )
}

/** One choice from a short list. */
export function ChoiceField<T extends string>({
  label,
  hint,
  options,
  value,
  placeholder,
  disabled = false,
  error,
  onChange,
}: {
  label: string
  hint?: ReactNode
  options: { value: T; label: string }[]
  /** Null while the file has none of the options. */
  value: T | null
  placeholder?: string
  disabled?: boolean
  error?: string
  onChange: (value: T) => void
}) {
  return (
    <Field invalid={error !== undefined} className="space-y-2">
      <FieldLabel className={LABEL_CLASS}>{label}</FieldLabel>
      <Select
        items={options}
        value={value}
        placeholder={placeholder}
        disabled={disabled}
        onValueChange={(next) => {
          const option = options.find((candidate) => candidate.value === next)
          if (option) onChange(option.value)
        }}>
        <SelectTrigger className="min-h-11 w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {hint ? <FieldDescription className={HINT_CLASS}>{hint}</FieldDescription> : null}
      <FieldError match className={ERROR_CLASS}>
        {error}
      </FieldError>
    </Field>
  )
}

/** Asks before a change that takes other parts of the file with it. */
export function ConfirmDialog({
  open,
  title,
  confirm,
  children,
  error,
  finalFocus,
  onConfirm,
  onClose,
}: {
  open: boolean
  title: string
  confirm: string
  children: ReactNode
  error?: string
  finalFocus?: ComponentProps<typeof DialogContent>["finalFocus"]
  onConfirm: () => void
  onClose: () => void
}) {
  const t = useTranslations("MicrotimingPlayground.editor")
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose()
      }}>
      <DialogContent
        showCloseButton={false}
        finalFocus={finalFocus}
        className="border-border-strong bg-popover top-1/2 left-1/2 max-h-[calc(100%-2rem)] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto p-6">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <div className="type-ui mt-4 space-y-3 wrap-anywhere">
          {children}
          {error ? (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          ) : null}
        </div>
        <DialogFooter className="mt-6">
          <DialogClose render={<Button variant="secondary" />}>{t("cancel")}</DialogClose>
          <Button variant="destructive" onClick={onConfirm}>
            {confirm}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Three inputs for one position. */
export function Coordinates({
  legend,
  hint,
  texts,
  disabled = false,
  error,
  describedBy,
  onType,
  onEnter,
}: {
  legend: string
  hint?: string
  texts: readonly string[]
  disabled?: boolean
  error?: string
  /** The message about the range as a whole. */
  describedBy?: string
  onType: (axis: number, text: string) => void
  /** Takes Enter, which would otherwise submit the form around the inputs. */
  onEnter?: () => void
}) {
  const id = useId()
  const described = [hint && `${id}-hint`, error && `${id}-error`, describedBy]
    .filter(Boolean)
    .join(" ")
  return (
    <fieldset disabled={disabled} className="min-w-0 space-y-2">
      <legend className={LABEL_CLASS}>{legend}</legend>
      <div className="grid grid-cols-3 gap-2 pt-2">
        {(["X", "Y", "Z"] as const).map((axis, index) => (
          <div key={axis} className="min-w-0 space-y-1">
            <Label htmlFor={`${id}-${axis}`} className="mono-label">
              {axis}
            </Label>
            <Input
              id={`${id}-${axis}`}
              autoComplete="off"
              value={texts[index]}
              aria-invalid={
                (error !== undefined && readWhole(texts[index]!, COORDINATE) === undefined) ||
                undefined
              }
              aria-describedby={described || undefined}
              onChange={(event) => onType(index, event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key !== "Enter" || !onEnter) return
                event.preventDefault()
                onEnter()
              }}
            />
          </div>
        ))}
      </div>
      {hint ? (
        <p id={`${id}-hint`} className={HINT_CLASS}>
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} className={ERROR_CLASS}>
          {error}
        </p>
      ) : null}
    </fieldset>
  )
}

export function FormButtons({ onCancel }: { onCancel: () => void }) {
  const t = useTranslations("MicrotimingPlayground.editor")
  return (
    <div className="flex flex-wrap gap-2">
      <Button type="submit" size="sm" className="min-h-11">
        {t("apply")}
      </Button>
      <Button variant="outline" size="sm" className="min-h-11" onClick={onCancel}>
        {t("cancel")}
      </Button>
    </div>
  )
}
