import { type Config, EditError, type EditProblem } from "@gtmc/microtiming/edit"

import type { Invalid } from "@/lib/microtiming/editor-config"

export interface PanelProps {
  config: Config
  /** One call is one undo step. Throws `EditError` when refused. */
  edit: (change: (draft: Config) => void) => void
  /** The failing field when it belongs to this panel. */
  invalid?: Invalid
}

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

/** A value from the file as the file writes it, cut to a readable length. */
export function shown(value: unknown): string {
  const text = JSON.stringify(value)
  return text.length > 60 ? `${text.slice(0, 60)}…` : text
}
