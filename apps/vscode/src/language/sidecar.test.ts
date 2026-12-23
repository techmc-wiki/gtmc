import { expect, it, vi } from "vite-plus/test"

import { checkSidecar } from "./sidecar"

// Only the extension host provides this module. The installed package has types alone.
vi.mock("vscode", () => ({
  l10n: {
    t: (message: string, ...args: unknown[]) =>
      message.replaceAll(/\{(\d+)\}/g, (_, index) => String(args[Number(index)])),
  },
}))

const bounds = { min: [0, 0, 0], max: [4, 4, 4] }
const live = JSON.stringify({ mode: "live", bounds })

it("points at the unresolved graph edge rather than another key with the same name", async () => {
  const source = JSON.stringify({
    bounds,
    defaultRoot: "cold",
    actions: { flip: { type: "lever", at: [0, 0, 0] } },
    nodes: {
      cold: { on: { flip: { to: "running" } } },
      running: { next: { ticks: 1, to: "missing" } },
    },
  })
  const [issue] = await checkSidecar(source, {
    kind: "interaction",
    hasPresentation: async () => false,
  })
  expect(issue.code).toBe("E_UNKNOWN_NODE")
  expect(source.slice(issue.start, issue.end)).toBe('"missing"')
})

it("locates the second duplicate key instead of silently accepting the JSON", async () => {
  const source = '{"intro": [], "intro": []}'
  const [issue] = await checkSidecar(source, {
    kind: "presentation",
    readInteraction: async () => undefined,
  })
  expect(issue.code).toBe("E_INTERACTION_JSON")
  expect(issue.start).toBe(source.lastIndexOf('"intro"'))
})

it("decodes escaped JSON pointers through objects and cue arrays", async () => {
  const source = JSON.stringify({
    branches: {
      "test/a~b": [{ at: { gameTick: 0 }, text: { en: "Tick", zh: "刻" }, ticks: 1201 }],
    },
  })
  const [issue] = await checkSidecar(source, {
    kind: "presentation",
    readInteraction: async () => undefined,
  })
  expect(source.slice(issue.start, issue.end)).toBe("1201")
})

function checkPair(input: string) {
  return checkSidecar("{}", {
    kind: "presentation",
    readInteraction: async () => new TextEncoder().encode(input),
  })
}

it("flags both sides of a live/presentation pair and clears the conflict when the mode changes", async () => {
  const [issue] = await checkSidecar(live, {
    kind: "interaction",
    hasPresentation: async () => true,
  })
  expect(live.slice(issue.start, issue.end)).toBe('"live"')
  const graph = JSON.stringify({ bounds, defaultRoot: "cold", explore: {} })
  expect(await checkPair(live)).toMatchObject([{ code: "E_INTERACTION_SCHEMA" }])
  expect(await checkPair(graph)).toEqual([])
  expect(await checkPair("{")).toEqual([])
})
