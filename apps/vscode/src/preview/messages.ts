export interface Asset {
  kind: "image" | "link" | "embed"
  path: string
}

export type PreviewRequest =
  | { type: "ready" }
  | { type: "resolve"; version: number; assets: Asset[] }
  | { type: "open"; version: number; index: number }

export type PreviewResponse =
  | { type: "render"; version: number; markdown: string }
  // One entry per request: a local image URL, a valid schematic handle, or a blocked asset.
  | { type: "resolved"; version: number; assets: (string | true | null)[] }
