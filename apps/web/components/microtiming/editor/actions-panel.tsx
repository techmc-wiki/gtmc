"use client"

import { addAction, type Config, removeAction, updateAction } from "@gtmc/microtiming/edit"
import { isActionType, isRecord } from "@gtmc/microtiming/wire"
import { useTranslations } from "next-intl"
import { type RefObject, useRef, useState } from "react"

import { ActionForm } from "@/components/microtiming/editor/action-form"
import { Detection, type DetectionProps } from "@/components/microtiming/editor/detection"
import { EntryRow, FormNotice, useEntryFocus } from "@/components/microtiming/editor/entries"
import {
  ConfirmDialog,
  ERROR_CLASS,
  GroupFault,
  HINT_CLASS,
  PanelInvalid,
  useProblemText,
} from "@/components/microtiming/editor/fields"
import { attempt, type PanelProps, shown } from "@/components/microtiming/editor/panel"
import type { Forms } from "@/components/microtiming/editor/use-forms"
import type { PickInPicture } from "@/components/microtiming/editor/use-pick"
import {
  type ClickableBlock,
  invalidAt,
  isPosition,
  type RemovalEffects,
  removalEffects,
  sameJson,
} from "@/lib/microtiming/editor-config"

export interface ActionsPanelProps extends PanelProps, DetectionProps {
  /** Every clickable block of the schematic. */
  blocks: readonly ClickableBlock[]
  /** The action on the block selected in the picture. */
  active?: string
  forms: Forms
  pickInPicture: PickInPicture
}

/** Sums up an action from the file and names what is wrong with it. */
function useDescribe() {
  const t = useTranslations("MicrotimingPlayground.editor")
  return (entry: unknown): { summary: string; faults: string[] } => {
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
}

/** Removes an action, asking first when steps of the flow depend on it. */
function useRemoval(
  { config, edit, forms }: Pick<ActionsPanelProps, "config" | "edit" | "forms">,
  root: RefObject<HTMLElement | null>,
  setFocus: (id?: string) => void,
) {
  const t = useTranslations("MicrotimingPlayground.editor")
  const problemText = useProblemText()
  const removeButton = useRef<HTMLElement>(null)
  const [removal, setRemoval] = useState<{ id: string; effects: RemovalEffects }>()
  const [confirming, setConfirming] = useState(false)
  const [refused, setRefused] = useState<string>()
  const { form } = forms

  function remove(id: string) {
    const problem = attempt(edit, (draft) => removeAction(draft, id))
    setRefused(problemText(problem))
    if (problem) return
    setConfirming(false)
    if (form?.panel === "actions" && form.id === id) forms.close()
    if (!confirming) setFocus()
  }
  function confirmRemoval() {
    if (!removal) return
    const effects = removalEffects(config, removal.id)
    // The flow changed while the question was open, so ask about what goes now.
    if (sameJson(effects, removal.effects)) remove(removal.id)
    else setRemoval({ id: removal.id, effects })
  }

  return {
    /** A refusal that no open question shows. */
    refused: confirming ? undefined : refused,
    clearRefused: () => setRefused(undefined),
    ask(id: string, button: HTMLElement) {
      removeButton.current = button
      const effects = removalEffects(config, id)
      if (!effects.steps.length) return remove(id)
      setRefused(undefined)
      setRemoval({ id, effects })
      setConfirming(true)
    },
    dialog: (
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
        {removal?.effects.unreachable.length ? (
          <>
            <p>{t("actions.removesStates")}</p>
            <ul className="mono-label list-disc space-y-1 ps-5">
              {removal.effects.unreachable.map((name) => (
                <li key={name}>{name}</li>
              ))}
            </ul>
          </>
        ) : null}
        <p>{removal?.effects.endsFlow ? t("actions.endsFlow") : t("actions.keepsFlow")}</p>
      </ConfirmDialog>
    ),
  }
}

export function ActionsPanel({
  config,
  edit,
  invalid,
  blocks,
  active,
  forms,
  onSelect,
  pickInPicture,
  discovery,
  onDiscover,
}: ActionsPanelProps) {
  const t = useTranslations("MicrotimingPlayground.editor")
  const describe = useDescribe()
  const [root, setFocus] = useEntryFocus()
  const removal = useRemoval({ config, edit, forms }, root, setFocus)
  const { form } = forms

  const broken = config.actions !== undefined && !isRecord(config.actions)
  const actions = isRecord(config.actions) ? config.actions : {}
  const ids = Object.keys(actions)

  function close(id?: string) {
    forms.close()
    setFocus(id)
  }
  /** Writes what the open form holds, and closes it unless refused. */
  function write(name: string, change: (draft: Config) => void) {
    const problem = attempt(edit, change)
    if (!problem) close(name)
    return problem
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
      <FormNotice panel="actions" forms={forms} />
      {removal.refused ? (
        <p role="alert" className={ERROR_CLASS}>
          {removal.refused}
        </p>
      ) : null}
      {form?.panel === "actions" && form.id === undefined ? (
        <ActionForm
          config={config}
          blocks={blocks}
          block={form.block}
          pickInPicture={pickInPicture}
          onApply={(name, fields) => write(name, (draft) => addAction(draft, name, fields))}
          onCancel={() => close()}
        />
      ) : null}
      {ids.length ? (
        <ul className="divide-border divide-y border-y">
          {ids.map((id) => {
            const entry = actions[id]
            const { summary, faults } = describe(entry)
            const at = isRecord(entry) && isPosition(entry.at) ? entry.at : null
            // The entry's own faults come first; the file's failing field shows only without them.
            const failing = faults.length ? undefined : invalidAt(invalid, `/actions/${id}`)
            return (
              <EntryRow
                key={id}
                id={id}
                summary={summary}
                faults={failing ? [failing] : faults}
                current={id === active}
                locked={form !== null}
                onSelect={at ? () => onSelect(at) : undefined}
                onEdit={
                  isRecord(entry)
                    ? () => {
                        removal.clearRefused()
                        forms.edit("actions", id)
                        if (at) onSelect(at)
                      }
                    : undefined
                }
                onRemove={(button) => removal.ask(id, button)}>
                {form?.panel === "actions" && form.id === id && isRecord(entry) ? (
                  <ActionForm
                    config={config}
                    blocks={blocks}
                    previous={id}
                    block={at && isActionType(entry.type) ? { type: entry.type, at } : null}
                    half={entry.half}
                    cutUnpress={entry.cutUnpress}
                    pickInPicture={pickInPicture}
                    onApply={(name, fields) =>
                      write(name, (draft) => updateAction(draft, id, name, fields))
                    }
                    onCancel={() => close(id)}
                  />
                ) : null}
              </EntryRow>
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
      {removal.dialog}
    </section>
  )
}
