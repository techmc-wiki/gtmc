export type StudioMode = "schematic" | "interaction" | "presentation"

/** The editor a panel leads to: a presentation from an interaction, an interaction from the others. */
export function siblingOf(mode: StudioMode) {
  return mode === "interaction" ? "presentation" : "interaction"
}

export type StudioRequest =
  | { type: "ready" }
  // Sent only when the webview can draw textures, so that other hosts never download a pack.
  | { type: "textures" }
  | { type: "openSibling" }
  | { type: "edit"; revision: number; text: string }

export type StudioUpdate =
  | { type: "document"; mode: StudioMode; revision: number; text: string }
  // A null file cannot be looked up, unlike one that does not exist.
  | { type: "schematic"; schematic?: Uint8Array | null; error?: string }
  | { type: "interaction"; interaction?: string | null; error?: string }
  | { type: "sibling"; exists: boolean | null }
  // Resource pack ZIP files, lowest priority first. Without any, blocks keep their flat colors.
  | { type: "textures"; packs: Uint8Array[]; error?: string }
