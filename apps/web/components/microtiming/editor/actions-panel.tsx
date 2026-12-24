"use client"

import {
  type ActionFields,
  addAction,
  type Config,
  removeAction,
  updateAction,
} from "@gtmc/microtiming/edit"
import { isActionType, isRecord } from "@gtmc/microtiming/wire"
import { useTranslations } from "next-intl"
import { useEffect, useRef, useState } from "react"

import { ActionForm, type PickBlock } from "@/components/microtiming/editor/action-form"
import { Detection, type DetectionProps } from "@/components/microtiming/editor/detection"
import {
  attempt,
  ConfirmDialog,
  ERROR_CLASS,
  GroupFault,
  HINT_CLASS,
  PanelInvalid,
  type PanelProps,
  shown,
  useProblemText,
} from "@/components/microtiming/editor/fields"
import { Button } from "@/components/ui/shadcn/button"
import { cn } from "@/lib/cn"
import {
  type ClickableBlock,
  entryChanged,
  invalidAt,
  isPosition,
  type RemovalEffects,
  removalEffects,
  sameJson,
} from "@/lib/microtiming/editor-config"

type OpenForm =
  | { kind: "add"; block: ClickableBlock }
  | { kind: "edit"; id: string; entry: unknown }

export interface ActionForms {
  form: OpenForm | null
  /** The entry whose form closed because undo or redo changed it. */
  closed?: string
  add: (block: ClickableBlock) => void
  edit: (id: string) => void
  close: () => void
}

/** The one open action form. The page holds it, so that the picture can open it too. */
export function useActionForms(config: Config): ActionForms {
  const [form, setForm] = useState<OpenForm | null>(null)
  const [closed, setClosed] = useState<string>()
  if (form?.kind === "edit" && entryChanged(config, form.id, form.entry)) {
    setForm(null)
    setClosed(form.id)
  }
  function open(next: OpenForm) {
    setForm(next)
    setClosed(undefined)
  }
  return {
    form,
    closed,
    add: (block) => open({ kind: "add", block }),
    edit: (id) => {
      if (isRecord(config.actions)) open({ kind: "edit", id, entry: config.actions[id] })
    },
    close: () => setForm(null),
  }
}

export interface ActionsPanelProps extends PanelProps, DetectionProps {
  /** The action on the block selected in the picture. */
  active?: string
  forms: ActionForms
  /** Must keep its identity between renders. */
  pickBlock: PickBlock
}

export function ActionsPanel({
  config,
  edit,
  invalid,
  active,
  forms,
  onSelect,
  pickBlock,
  discovery,
  onDiscover,
}: ActionsPanelProps) {
  const t = useTranslations("MicrotimingPlayground.editor")
  const problemText = useProblemText()
  const root = useRef<HTMLElement>(null)
  const removeButton = useRef<HTMLElement>(null)
  const [removal, setRemoval] = useState<{ id: string; effects: RemovalEffects }>()
  const [confirming, setConfirming] = useState(false)
  const [refused, setRefused] = useState<string>()
  /** Where focus goes once a form has closed. A new object each time. */
  const [focus, setFocus] = useState<{ id?: string }>()
  const { form, closed } = forms

  useEffect(() => {
    if (!focus) return
    const { id } = focus
    const target =
      id !== undefined &&
      root.current?.querySelector<HTMLElement>(`[data-edit="${CSS.escape(id)}"]`)
    ;(target || root.current)?.focus()
  }, [focus])

  const broken = config.actions !== undefined && !isRecord(config.actions)
  const actions = isRecord(config.actions) ? config.actions : {}
  const ids = Object.keys(actions)

  function openEntry(id: string) {
    const entry = actions[id]
    setRefused(undefined)
    forms.edit(id)
    if (isRecord(entry) && isPosition(entry.at)) onSelect(entry.at)
  }
  function close(id?: string) {
    forms.close()
    setFocus({ id })
  }
  function remove(id: string) {
    const problem = attempt(edit, (draft) => removeAction(draft, id))
    setRefused(problemText(problem))
    if (problem) return
    setConfirming(false)
    if (form?.kind === "edit" && form.id === id) forms.close()
    if (!confirming) setFocus({})
  }
  function askRemoval(id: string) {
    const effects = removalEffects(config, id)
    if (!effects.steps.length) return remove(id)
    setRefused(undefined)
    setRemoval({ id, effects })
    setConfirming(true)
  }
  function confirmRemoval() {
    if (!removal) return
    const effects = removalEffects(config, removal.id)
    // The flow changed while the question was open, so ask about what goes now.
    if (sameJson(effects, removal.effects)) remove(removal.id)
    else setRemoval({ id: removal.id, effects })
  }

  function describe(entry: unknown): { summary: string; faults: string[] } {
    if (!isRecord(entry)) {
      return { summary: "", faults: [t("fault.value", { value: shown(entry) })] }
    }
    const { type, at, half, cutUnpress } = entry
    const faults: string[] = []
    const parts: string[] = []
    const check = (label: string, value: unknown, valid: boolean) => {
      if (value === undefined) faults.push(t("fault.missing", { label }))
      else if (!valid) faults.push(t("fault.named", { label, value: shown(value) }))
    }
    check(t("actions.kind"), type, isActionType(type))
    check(t("actions.position"), at, isPosition(at))
    if (isActionType(type) && isPosition(at)) {
      parts.push(t("detection.blockAt", { type, at: at.join(", ") }))
    } else if (isActionType(type)) parts.push(t(`kinds.${type}`))
    else if (isPosition(at)) parts.push(at.join(", "))
    if (half !== undefined) {
      const valid = type === "door" && (half === "lower" || half === "upper")
      check(t("actions.half"), half, valid)
      if (valid) parts.push(t(`actions.halves.${half}`))
    }
    if (cutUnpress !== undefined) {
      const valid = type === "button" && cutUnpress === true
      check(t("actions.staysPressed"), cutUnpress, valid)
      if (valid) parts.push(t("actions.staysPressed"))
    }
    return { summary: parts.join(t("separator")), faults }
  }

  return (
    <section
      ref={root}
      tabIndex={-1}
      aria-label={t("actions.title")}
      className="focus-ring space-y-4">
      <PanelInvalid
        invalid={invalid}
        places={broken ? ["/actions"] : ids.map((id) => `/actions/${id}`)}
      />
      {broken ? (
        <GroupFault path="/actions" value={config.actions} expected="group" />
      ) : form ? null : (
        <p className={HINT_CLASS}>{t("actions.hint")}</p>
      )}
      <output className="type-ui text-warning block empty:hidden">
        {closed === undefined ? null : t("actions.closed", { name: closed })}
      </output>
      {refused && !confirming ? (
        <p role="alert" className={ERROR_CLASS}>
          {refused}
        </p>
      ) : null}
      {form?.kind === "add" ? (
        <ActionForm
          config={config}
          block={form.block}
          pickBlock={pickBlock}
          onApply={(name, fields) => {
            const problem = attempt(edit, (draft) => addAction(draft, name, fields))
            if (!problem) close(name)
            return problem
          }}
          onCancel={() => close()}
        />
      ) : null}
      {ids.length ? (
        <ul className="divide-border divide-y border-y">
          {ids.map((id) => {
            const entry = actions[id]
            const { summary, faults } = describe(entry)
            const at = isRecord(entry) && isPosition(entry.at) ? entry.at : null
            const failing = faults.length ? undefined : invalidAt(invalid, `/actions/${id}`)
            const current = id === active
            const editing = form?.kind === "edit" && form.id === id
            return (
              <li
                key={id}
                data-failing={failing || faults.length ? true : undefined}
                className="space-y-2 py-2">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={!at}
                    aria-current={current || undefined}
                    className={cn(
                      "focus-ring min-h-11 min-w-0 flex-1 px-2 py-1 text-start",
                      at && "hover:bg-accent/25 cursor-pointer",
                      current && "bg-info/10",
                    )}
                    onClick={() => at && onSelect(at)}>
                    <span className="type-ui block font-medium wrap-anywhere">{id}</span>
                    <span className={HINT_CLASS}>{summary}</span>
                  </button>
                  {isRecord(entry) ? (
                    <Button
                      variant="outline"
                      size="sm"
                      className="min-h-11"
                      data-edit={id}
                      disabled={form !== null}
                      aria-label={t("actions.editNamed", { name: id })}
                      onClick={() => openEntry(id)}>
                      {t("actions.edit")}
                    </Button>
                  ) : null}
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-destructive min-h-11"
                    aria-label={t("actions.removeNamed", { name: id })}
                    onClick={(event) => {
                      removeButton.current = event.currentTarget
                      askRemoval(id)
                    }}>
                    {t("actions.remove")}
                  </Button>
                </div>
                {[...faults, failing].map((fault) =>
                  fault ? (
                    <p key={fault} className={cn(ERROR_CLASS, "px-2")}>
                      {fault}
                    </p>
                  ) : null,
                )}
                {editing && isRecord(entry) ? (
                  <ActionForm
                    config={config}
                    previous={id}
                    block={at && isActionType(entry.type) ? { type: entry.type, at } : null}
                    half={entry.half}
                    cutUnpress={entry.cutUnpress}
                    pickBlock={pickBlock}
                    onApply={(name: string, fields: ActionFields) => {
                      const problem = attempt(edit, (draft) =>
                        updateAction(draft, id, name, fields),
                      )
                      if (!problem) close(name)
                      return problem
                    }}
                    onCancel={() => close(id)}
                  />
                ) : null}
              </li>
            )
          })}
        </ul>
      ) : broken || form ? null : (
        <p className={HINT_CLASS}>{t("actions.empty")}</p>
      )}
      <Detection
        discovery={discovery}
        disabled={broken}
        onDiscover={onDiscover}
        onSelect={onSelect}
      />
      <ConfirmDialog
        open={confirming}
        title={t("actions.removeNamed", { name: removal?.id ?? "" })}
        confirm={t("actions.remove")}
        error={refused}
        finalFocus={() => (removeButton.current?.isConnected ? removeButton.current : root.current)}
        onConfirm={confirmRemoval}
        onClose={() => {
          setConfirming(false)
          setRefused(undefined)
        }}>
        <p>{t("actions.removesSteps")}</p>
        <ul className="mono-label list-disc space-y-1 ps-5">
          {removal?.effects.steps.map(({ from, to }) => (
            <li key={from}>
              {from} → {typeof to === "string" ? to : shown(to ?? null)}
            </li>
          ))}
        </ul>
        <p>{removal?.effects.endsFlow ? t("actions.endsFlow") : t("actions.keepsFlow")}</p>
      </ConfirmDialog>
    </section>
  )
}
