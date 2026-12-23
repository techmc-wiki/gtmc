export type StudioMode = "schematic" | "interaction" | "presentation"

export type StudioRequest =
  | { type: "ready" }
  | { type: "openInteraction" }
  | { type: "edit"; revision: number; text: string }

export type StudioUpdate =
  | { type: "document"; mode: StudioMode; revision: number; text: string }
  // A null file cannot be looked up, unlike one that does not exist.
  | { type: "schematic"; schematic?: Uint8Array | null; error?: string }
  | { type: "interaction"; interaction?: string | null; error?: string }
