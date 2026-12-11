import type { Sha } from "./types"

export type ObjectKind =
  | "manifest"
  | "blueprint"
  | "sidecar"
  | "snapshot"
  | "core"
  | "events"
  | "steps"
  | "view"

export const OBJECT_EXTENSION: Record<ObjectKind, string> = {
  manifest: "json",
  blueprint: "litematic",
  sidecar: "json",
  snapshot: "json",
  core: "json",
  events: "json",
  steps: "json",
  view: "json",
}

/** `<sha256>/<kind>.<ext>`, relative to the publication root. */
export function objectPath(object: { kind: ObjectKind; sha256: Sha }): string {
  return `${object.sha256}/${object.kind}.${OBJECT_EXTENSION[object.kind]}`
}
