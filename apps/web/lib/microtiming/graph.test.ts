import type { Change, InteractionManifest, Ref, SnapshotRef, Track } from "@gtmc/microtiming/wire"
import { describe, expect, test } from "vite-plus/test"

import { pickChoice, policyOf } from "./graph"

const REF: Ref = { sha256: "sha", bytes: 1 }
const SNAPSHOT: SnapshotRef = { kind: "snapshot", object: REF }

function track(): Track {
  return { durationGt: 1, core: REF, events: REF, steps: REF, view: REF }
}

const manifest: InteractionManifest = {
  blueprint: { ...REF, format: "litematic" },
  placementOffset: [0, 0, 0],
  blockIndexes: {},
  bounds: { min: [0, 0, 0], max: [5, 5, 5] },
  defaultRootNodeId: "root",
  actions: {
    alpha: { at: [0, 1, 2], type: "lever" },
    zap: { at: [3, 4, 5], type: "button" },
    door: { at: [1, 1, 1], type: "door", half: "upper" },
    gate: { at: [2, 1, 1], type: "door" },
  },
  nodes: {
    root: {
      snapshot: SNAPSHOT,
      on: { zap: "toStop", alpha: "toMiddle" },
      randomTicks: { waitGt: 80, branches: [{ branch: "toRandom", weight: 1 }] },
    },
    middle: { snapshot: SNAPSHOT, next: "toStop" },
    end: { snapshot: SNAPSHOT, stop: true },
    chance: {
      snapshot: SNAPSHOT,
      random: [
        { branch: "chanceToStop", weight: 0.25 },
        { branch: "chanceToTick", weight: 0.75 },
      ],
    },
    tickStop: {
      snapshot: SNAPSHOT,
      stop: true,
      randomTicks: { waitGt: 120, branches: [{ branch: "tickToStop", weight: 1 }] },
    },
    doorNode: { snapshot: SNAPSHOT, on: { door: "toMiddle", gate: "toStop" } },
  },
  branches: {
    toMiddle: { sourceNodeId: "root", targetNodeId: "middle", end: "quiet", track: track() },
    toStop: { sourceNodeId: "root", targetNodeId: "end", end: "fixed", track: track() },
    toRandom: { sourceNodeId: "root", targetNodeId: "chance", end: "quiet", track: track() },
    chanceToStop: { sourceNodeId: "chance", targetNodeId: "end", end: "fixed", track: track() },
    chanceToTick: {
      sourceNodeId: "chance",
      targetNodeId: "tickStop",
      end: "fixed",
      track: track(),
    },
    tickToStop: { sourceNodeId: "tickStop", targetNodeId: "end", end: "fixed", track: track() },
  },
}

const publication = {
  manifest,
  nodeCells: new Map([
    [
      "doorNode",
      [
        { pos: [1, 1, 1], state: "minecraft:oak_door[facing=north,half=lower]" },
        { pos: [2, 1, 1], state: "minecraft:oak_door[facing=north,half=upper]" },
      ] satisfies Change[],
    ],
  ]),
}

describe("policyOf", () => {
  test("an on node resolves sorted actions alongside its random ticks", () => {
    expect(policyOf(publication, "root")).toEqual({
      kind: "actions",
      actions: [
        { action: "alpha", branchId: "toMiddle", to: "middle", at: [0, 1, 2], type: "lever" },
        { action: "zap", branchId: "toStop", to: "end", at: [3, 4, 5], type: "button" },
      ],
      randomTicks: { waitGt: 80, choices: [{ branchId: "toRandom", to: "chance", weight: 1 }] },
    })
  })

  test("a door action carries its declared half and the position of its lower half", () => {
    expect(policyOf(publication, "doorNode")).toEqual({
      kind: "actions",
      actions: [
        {
          action: "door",
          branchId: "toMiddle",
          to: "middle",
          at: [1, 1, 1],
          type: "door",
          half: "upper",
        },
        { action: "gate", branchId: "toStop", to: "end", at: [2, 0, 1], type: "door" },
      ],
    })
  })

  test("a next node resolves the branch target", () => {
    expect(policyOf(publication, "middle")).toEqual({
      kind: "next",
      branchId: "toStop",
      to: "end",
    })
  })

  test("a stop node yields a stop policy", () => {
    expect(policyOf(publication, "end")).toEqual({ kind: "stop" })
  })

  test("a random node resolves branch targets and weights", () => {
    expect(policyOf(publication, "chance")).toEqual({
      kind: "random",
      choices: [
        { branchId: "chanceToStop", to: "end", weight: 0.25 },
        { branchId: "chanceToTick", to: "tickStop", weight: 0.75 },
      ],
    })
  })

  test("a stop node can offer random ticks", () => {
    expect(policyOf(publication, "tickStop")).toEqual({
      kind: "stop",
      randomTicks: { waitGt: 120, choices: [{ branchId: "tickToStop", to: "end", weight: 1 }] },
    })
  })

  test("an unknown node throws", () => {
    expect(() => policyOf(publication, "ghost")).toThrow("publication: unknown node ghost")
  })

  test("an unknown branch throws", () => {
    const broken: InteractionManifest = {
      ...manifest,
      nodes: { ...manifest.nodes, middle: { snapshot: SNAPSHOT, next: "missing" } },
    }
    expect(() => policyOf({ ...publication, manifest: broken }, "middle")).toThrow(
      "publication: unknown branch missing",
    )
  })

  test("an unknown action throws", () => {
    const broken: InteractionManifest = {
      ...manifest,
      nodes: { ...manifest.nodes, root: { snapshot: SNAPSHOT, on: { ghost: "toMiddle" } } },
    }
    expect(() => policyOf({ ...publication, manifest: broken }, "root")).toThrow(
      "publication: unknown action ghost",
    )
  })
})

describe("pickChoice", () => {
  const choices = [
    { branchId: "first", to: "root", weight: 0.25 },
    { branchId: "second", to: "middle", weight: 0.5 },
    { branchId: "last", to: "end", weight: 0.2499999999999998 },
  ]

  test.each([
    [0, "first"],
    [0.75 - Number.EPSILON, "second"],
    [0.75, "last"],
    [1 - Number.EPSILON / 2, "last"],
  ])("roll %s selects %s", (roll, branchId) => {
    expect(pickChoice(choices, roll).branchId).toBe(branchId)
  })
})
