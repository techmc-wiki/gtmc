"use client"

import { addAction, removeAction, updateAction } from "@gtmc/microtiming/edit"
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
  invalidAt,
  isPosition,
  type RemovalEffects,
  removalEffects,
  sameJson,
} from "@/lib/microtiming/editor-config"

export interface ActionsPanelProps extends PanelProps, DetectionProps {
  /** The action on the block selected in the picture. */
  active?: string
  forms: Forms
  pickInPicture: PickInPicture
}

/** What one field of an action adds to its summary, or what is wrong with it. */
interface Described {
  part?: string
  fault?: string
}

/** Sums up an action from the file and names what is wrong with it. */
function useDescribe() {
  const t = useTranslations("MicrotimingPlayground.editor")

  function requiredFault(label: string, value: unknown, valid: boolean) {
    if (value === undefined) return t("fault.missing", { label })
    return valid ? undefined : t("fault.named", { label, value: shown(value) })
  }
  function describePlace(type: unknown, at: unknown): string | undefined {
    if (isActionType(type)) {
      return isPosition(at)
        ? t("detection.blockAt", { type, at: at.join(", ") })
        : t(`kinds.${type}`)
    }
    return isPosition(at) ? at.join(", ") : undefined
  }
  function describeHalf(type: unknown, half: unknown): Described {
    if (half === undefined) return {}
    if (type === "door" && (half === "lower" || half === "upper")) {
      return { part: t(`actions.halves.${half}`) }
    }
    return { fault: t("fault.named", { label: t("actions.half"), value: shown(half) }) }
  }
  function describeStaysPressed(type: unknown, cutUnpress: unknown): Described {
    if (cutUnpress === undefined) return {}
    const label = t("actions.staysPressed")
    if (type === "button" && cutUnpress === true) return { part: label }
    return { fault: t("fault.named", { label, value: shown(cutUnpress) }) }
  }

  return (entry: unknown): { summary: string; faults: string[] } => {
    if (!isRecord(entry)) {
      return { summary: "", faults: [t("fault.value", { value: shown(entry) })] }
    }
    const { type, at, half, cutUnpress } = entry
    const fields: Described[] = [
      { fault: requiredFault(t("actions.kind"), type, isActionType(type)) },
      { fault: requiredFault(t("actions.position"), at, isPosition(at)) },
      { part: describePlace(type, at) },
      describeHalf(type, half),
      describeStaysPressed(type, cutUnpress),
    ]
    return {
      summary: fields.flatMap(({ part }) => part ?? []).join(t("separator")),
      faults: fields.flatMap(({ fault }) => fault ?? []),
    }
  }
}

/** The entry's own faults come first; the file's failing field shows only without them. */
function rowFaults(faults: string[], invalid: PanelProps["invalid"], id: string) {
  if (faults.length) return faults
  const failing = invalidAt(invalid, `/actions/${id}`)
  return failing ? [failing] : faults
}

interface Removal {
  removal?: { id: string; effects: RemovalEffects }
  confirming: boolean
  refused?: string
  clearRefused: () => void
  ask: (id: string, button: HTMLElement) => void
  confirm: () => void
  cancel: () => void
  finalFocus: () => HTMLElement | null
}

/** The question asked before removing an action that steps of the flow depend on. */
function useRemoval({
  config,
  edit,
  forms,
  root,
  setFocus,
}: Pick<PanelProps, "config" | "edit"> & {
  forms: Forms
  root: RefObject<HTMLElement | null>
  setFocus: (id?: string) => void
}): Removal {
  const problemText = useProblemText()
  const removeButton = useRef<HTMLElement>(null)
  const [removal, setRemoval] = useState<Removal["removal"]>()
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

  return {
    removal,
    confirming,
    refused,
    clearRefused: () => setRefused(undefined),
    ask(id, button) {
      removeButton.current = button
      const effects = removalEffects(config, id)
      if (!effects.steps.length) return remove(id)
      setRefused(undefined)
      setRemoval({ id, effects })
      setConfirming(true)
    },
    confirm() {
      if (!removal) return
      const effects = removalEffects(config, removal.id)
      // The flow changed while the question was open, so ask about what goes now.
      if (sameJson(effects, removal.effects)) remove(removal.id)
      else setRemoval({ id: removal.id, effects })
    },
    cancel() {
      setConfirming(false)
      setRefused(undefined)
    },
    finalFocus: () => (removeButton.current?.isConnected ? removeButton.current : root.current),
  }
}

function RemovalDialog({
  removal,
  confirming,
  refused,
  confirm,
  cancel,
  finalFocus,
}: Omit<Removal, "ask" | "clearRefused">) {
  const t = useTranslations("MicrotimingPlayground.editor")
  return (
    <ConfirmDialog
      open={confirming}
      title={t("actions.removeNamed", { name: removal?.id ?? "" })}
      confirm={t("actions.remove")}
      error={refused}
      finalFocus={finalFocus}
      onConfirm={confirm}
      onClose={cancel}>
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
  )
}

type ActionFormProps = Pick<PanelProps, "config" | "edit"> & {
  pickInPicture: PickInPicture
  /** Closes the form and moves the focus to the Edit button of `id`, or to the panel. */
  onClose: (id?: string) => void
}

function NewActionForm({
  config,
  edit,
  forms,
  pickInPicture,
  onClose,
}: ActionFormProps & { forms: Forms }) {
  const { form } = forms
  if (form?.panel !== "actions" || form.id !== undefined) return null
  return (
    <ActionForm
      config={config}
      block={form.block}
      pickInPicture={pickInPicture}
      onApply={(name, fields) => {
        const problem = attempt(edit, (draft) => addAction(draft, name, fields))
        if (!problem) onClose(name)
        return problem
      }}
      onCancel={() => onClose()}
    />
  )
}

function EditActionForm({
  id,
  entry,
  config,
  edit,
  pickInPicture,
  onClose,
}: ActionFormProps & { id: string; entry: Record<string, unknown> }) {
  const { type, at, half, cutUnpress } = entry
  return (
    <ActionForm
      config={config}
      previous={id}
      block={isPosition(at) && isActionType(type) ? { type, at } : null}
      half={half}
      cutUnpress={cutUnpress}
      pickInPicture={pickInPicture}
      onApply={(name, fields) => {
        const problem = attempt(edit, (draft) => updateAction(draft, id, name, fields))
        if (!problem) onClose(name)
        return problem
      }}
      onCancel={() => onClose(id)}
    />
  )
}

interface ActionRowProps extends ActionFormProps, Pick<PanelProps, "invalid"> {
  id: string
  entry: unknown
  current: boolean
  /** Its form is the open one. */
  editing: boolean
  /** A form is open. */
  locked: boolean
  onSelect: DetectionProps["onSelect"]
  onEdit: (id: string) => void
  onRemove: (id: string, button: HTMLElement) => void
}

function ActionRow({
  id,
  entry,
  invalid,
  current,
  editing,
  locked,
  onSelect,
  onEdit,
  onRemove,
  ...formProps
}: ActionRowProps) {
  const describe = useDescribe()
  const { summary, faults } = describe(entry)
  const record = isRecord(entry) ? entry : null
  const at = record && isPosition(record.at) ? record.at : null
  return (
    <EntryRow
      id={id}
      summary={summary}
      faults={rowFaults(faults, invalid, id)}
      current={current}
      locked={locked}
      onSelect={at ? () => onSelect(at) : undefined}
      onEdit={
        record
          ? () => {
              onEdit(id)
              if (at) onSelect(at)
            }
          : undefined
      }
      onRemove={(button) => onRemove(id, button)}>
      {editing && record ? <EditActionForm {...formProps} id={id} entry={record} /> : null}
    </EntryRow>
  )
}

type ActionListProps = Omit<ActionRowProps, "id" | "entry" | "current" | "editing" | "locked"> & {
  ids: string[]
  actions: Record<string, unknown>
  active?: string
  forms: Forms
  broken: boolean
}

function ActionList({ ids, actions, active, forms, broken, ...rowProps }: ActionListProps) {
  const t = useTranslations("MicrotimingPlayground.editor")
  const { form } = forms
  const editingId = form?.panel === "actions" ? form.id : undefined
  if (!ids.length) {
    return broken || form ? null : <p className={HINT_CLASS}>{t("actions.empty")}</p>
  }
  return (
    <ul className="divide-border divide-y border-y">
      {ids.map((id) => (
        <ActionRow
          {...rowProps}
          key={id}
          id={id}
          entry={actions[id]}
          current={id === active}
          editing={id === editingId}
          locked={form !== null}
        />
      ))}
    </ul>
  )
}

export function ActionsPanel({
  config,
  edit,
  invalid,
  active,
  forms,
  onSelect,
  pickInPicture,
  discovery,
  onDiscover,
}: ActionsPanelProps) {
  const t = useTranslations("MicrotimingPlayground.editor")
  const [root, setFocus] = useEntryFocus()
  const { ask, clearRefused, ...removal } = useRemoval({ config, edit, forms, root, setFocus })

  const broken = config.actions !== undefined && !isRecord(config.actions)
  const actions = isRecord(config.actions) ? config.actions : {}
  const ids = Object.keys(actions)

  function openEntry(id: string) {
    clearRefused()
    forms.edit("actions", id)
  }
  function close(id?: string) {
    forms.close()
    setFocus(id)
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
      ) : forms.form ? null : (
        <p className={HINT_CLASS}>{t("actions.hint")}</p>
      )}
      <FormNotice panel="actions" forms={forms} />
      {removal.refused && !removal.confirming ? (
        <p role="alert" className={ERROR_CLASS}>
          {removal.refused}
        </p>
      ) : null}
      <NewActionForm
        config={config}
        edit={edit}
        forms={forms}
        pickInPicture={pickInPicture}
        onClose={close}
      />
      <ActionList
        ids={ids}
        actions={actions}
        active={active}
        forms={forms}
        broken={broken}
        config={config}
        edit={edit}
        invalid={invalid}
        pickInPicture={pickInPicture}
        onClose={close}
        onSelect={onSelect}
        onEdit={openEntry}
        onRemove={ask}
      />
      <Detection
        discovery={discovery}
        disabled={broken}
        onDiscover={onDiscover}
        onSelect={onSelect}
      />
      <RemovalDialog {...removal} />
    </section>
  )
}
