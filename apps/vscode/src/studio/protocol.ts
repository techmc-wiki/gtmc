export type StudioMode = "schematic" | "interaction" | "presentation"

export type StudioRequest =
  | { type: "ready" }
  | { type: "openInteraction" }
  | { type: "edit"; revision: number; text: string }

export type StudioUpdate =
  | { type: "document"; mode: StudioMode; revision: number; text: string }
  | { type: "schematic"; schematic?: Uint8Array; error?: string }
  | { type: "interaction"; interaction?: string; error?: string }
