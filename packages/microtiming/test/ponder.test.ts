import { readFileSync } from "node:fs"

import {
  createPonderResources,
  createScene,
  type PonderResourcesJson,
  type StructureTemplate,
} from "@gtmc/ponder"
import { describe, expect, test } from "vite-plus/test"

import {
  assertStatesSupported,
  type BranchCores,
  emitBranch,
  eventFrames,
  LEAD_TICKS,
  loadBranchSteps,
  loadBranchView,
  noteColor,
  NOTE_COLORS,
  publicationOf,
  templateOf,
  type SimPublication,
} from "../src/ponder"
import type {
  Branch,
  Change,
  Core,
  InteractionManifest,
  Pos,
  Step,
  Track,
  TraceViewFrame,
} from "../src/wire"

const resources = createPonderResources(
  JSON.parse(
    readFileSync(
      new URL("../../ponder/test/fixtures/mini-resources.json", import.meta.url),
      "utf-8",
    ),
  ) as PonderResourcesJson,
)

const ROOT = "https://example.test/publication"

const BOUNDS = { min: [0, 0, 0] as Pos, max: [2, 0, 0] as Pos }

const TRACK: Track = {
  durationGt: 1,
  core: { sha256: "core", bytes: 0 },
  events: { sha256: "events", bytes: 0 },
  steps: { sha256: "steps", bytes: 0 },
  view: { sha256: "view", bytes: 0 },
}

/** A publication with one root node and one quiet branch. */
function simPublication(
  nodeCells: Map<string, Change[]>,
  branchCores: Map<string, BranchCores>,
  bounds: { min: Pos; max: Pos } = BOUNDS,
): SimPublication {
  const branch: Branch = {
    sourceNodeId: "root",
    targetNodeId: "root",
    end: "quiet",
    track: TRACK,
  }
  const manifest: InteractionManifest = {
    blueprint: { sha256: "blueprint", bytes: 0, format: "litematic" },
    placementOffset: [0, 0, 0],
    blockIndexes: {},
    bounds,
    defaultRootNodeId: "root",
    actions: {},
    nodes: {
      root: {
        snapshot: { kind: "snapshot", object: { sha256: "root", bytes: 0 } },
        stop: true,
      },
    },
    branches: { edge: branch },
  }
  return publicationOf(ROOT, manifest, nodeCells, new Map(), branchCores)
}

const ROOT_CELLS: Change[] = [
  { pos: [0, 0, 0], state: "minecraft:stone" },
  { pos: [1, 0, 0], state: "minecraft:redstone_lamp[lit=false]" },
  { pos: [2, 0, 0], state: null },
]

const ENTRY: Change = { pos: [1, 0, 0], state: "minecraft:redstone_lamp[lit=true]" }
const PAINT_STONE: Change = { pos: [0, 0, 0], state: "minecraft:white_concrete" }
const RESTORE_LAMP: Change = { pos: [1, 0, 0], state: "minecraft:redstone_lamp[lit=false]" }

const CORE: Core = {
  entryFrame: { delta: [ENTRY], writes: [ENTRY], effects: [] },
  frames: [
    { delta: [PAINT_STONE], writes: [PAINT_STONE], effects: [] },
    { delta: [RESTORE_LAMP], writes: [RESTORE_LAMP], effects: [] },
  ],
}

/** The CORE run's events: writes, an effective event that writes nothing, and an ineffective one. */
const STEPS: Step[] = (
  [
    ["action.begin", 0, true],
    ["world.write", 1, true],
    ["tileTick.query", 1, false],
    ["world.write", 2, true],
    ["world.write", 3, true],
  ] as const
).map(([kind, writes, effective], seq) => ({
  tick: 0,
  seq,
  kind,
  phase: "between_ticks",
  block: null,
  effective,
  pos: null,
  parent: null,
  writes,
}))

/** A write step at `tick`, for frame timing. */
function stepAt(tick: number, effective = true): Step {
  return { ...STEPS[1]!, tick, effective }
}

function sceneFor(core: Core, template: StructureTemplate, mode: "tick" | "event") {
  return createScene(
    {
      schematic: "",
      program: (builder, util) =>
        emitBranch(builder, util, core, STEPS, mode, "en", [], [], BOUNDS.min),
    },
    template,
    resources,
  )
}

const TEMPLATE = templateOf(
  simPublication(new Map([["root", ROOT_CELLS]]), new Map()),
  "root",
  resources,
)

const LOWER_TRACK: Track = {
  ...TRACK,
  core: { sha256: "lower-core", bytes: 0 },
  steps: { sha256: "lower-steps", bytes: 0 },
  view: { sha256: "lower-view", bytes: 0 },
}

const UPPER_TRACK: Track = {
  ...TRACK,
  core: { sha256: "upper-core", bytes: 0 },
  steps: { sha256: "upper-steps", bytes: 0 },
  view: { sha256: "upper-view", bytes: 0 },
}

const LOWER_STEPS: Step[] = [
  {
    tick: 0,
    seq: 0,
    kind: "world.write",
    phase: "between_ticks",
    block: "minecraft:oak_door",
    effective: true,
    pos: [1, 0, 0],
    parent: null,
    writes: 1,
  },
]

const UPPER_STEPS: Step[] = [
  ...LOWER_STEPS,
  {
    tick: 1,
    seq: 0,
    kind: "world.write",
    phase: "blockTicks.run",
    block: "minecraft:oak_door",
    effective: false,
    pos: [1, 1, 0],
    parent: [0, 0],
    writes: 2,
  },
]

const LOWER_VIEW: TraceViewFrame[] = [{ tick: 0, player: false, roots: [] }]
const UPPER_VIEW: TraceViewFrame[] = [
  { tick: 1, player: false, roots: [] },
  { tick: 2, player: false, roots: [] },
]

/** Serves publication objects by URL so the loaders run without a server. */
function serve(files: Record<string, unknown>): () => void {
  const original = globalThis.fetch
  globalThis.fetch = (async (input: Parameters<typeof fetch>[0]) => {
    const url = String(input)
    const name = url.startsWith(`${ROOT}/`) ? url.slice(ROOT.length + 1) : url
    if (!(name in files)) return new Response(null, { status: 404 })
    return new Response(JSON.stringify(files[name]), { status: 200 })
  }) as typeof fetch
  return () => {
    globalThis.fetch = original
  }
}

function doorBranch(): Branch {
  return {
    sourceNodeId: "root",
    targetNodeId: "root",
    end: "fixed",
    doorTracks: { lower: LOWER_TRACK, upper: UPPER_TRACK },
  }
}

function singleTrackBranch(): Branch {
  return { sourceNodeId: "root", targetNodeId: "root", end: "quiet", track: TRACK }
}

describe("ponder publication layer", () => {
  test("templateOf rebases snapshot cells and skips air", () => {
    const cells: Change[] = [
      { pos: [5, 2, -3], state: "minecraft:stone" },
      { pos: [6, 2, -2], state: null },
      { pos: [7, 2, -1], state: "minecraft:redstone_lamp[lit=true]" },
    ]
    const template = templateOf(
      simPublication(new Map([["root", cells]]), new Map(), {
        min: [5, 2, -3],
        max: [7, 2, -1],
      }),
      "root",
      resources,
    )

    expect([template.size.x, template.size.y, template.size.z]).toEqual([3, 1, 3])
    expect(
      template.blocks.map((block) => [[block.pos.x, block.pos.y, block.pos.z], block.state.name]),
    ).toEqual([
      [[0, 0, 0], "minecraft:stone"],
      [[2, 0, 2], "minecraft:redstone_lamp"],
    ])
    expect(template.blocks[1]!.state.get("lit")).toBe("true")
  })

  test("templateOf rejects a node published as the blueprint", () => {
    const publication = simPublication(new Map(), new Map())
    expect(() => templateOf(publication, "root", resources)).toThrow(
      `${ROOT}: snapshot for node root is missing`,
    )
  })

  test("assertStatesSupported parses fixture states and reports unknown ones", () => {
    expect(() =>
      assertStatesSupported(
        simPublication(
          new Map([["root", ROOT_CELLS]]),
          new Map([["edge", { lower: CORE, upper: null }]]),
        ),
        resources,
      ),
    ).not.toThrow()

    const unknown = simPublication(
      new Map([["root", [{ pos: [1, 2, 3], state: "minecraft:not_a_block" }]]]),
      new Map(),
    )
    expect(() => assertStatesSupported(unknown, resources)).toThrow(
      /minecraft:not_a_block \(1, 2, 3, node root\)/,
    )
  })

  test("assertStatesSupported checks moving piston pushed states", () => {
    const pushedState: Core = {
      entryFrame: {
        delta: [
          {
            pos: [1, 2, 3],
            state: "minecraft:stone",
            renderData: {
              kind: "moving_piston",
              pushedState: "minecraft:not_a_block",
              facing: "east",
              extending: true,
              source: false,
              progress: 0.5,
              lastProgress: 0,
            },
          },
        ],
        writes: [],
        effects: [],
      },
      frames: [],
    }
    const publication = simPublication(
      new Map(),
      new Map([["edge", { lower: pushedState, upper: null }]]),
    )
    expect(() => assertStatesSupported(publication, resources)).toThrow(
      /minecraft:not_a_block \(1, 2, 3, branch edge lower pushed\)/,
    )
  })

  test("tick mode shows the entry after LEAD_TICKS and one frame per tick", () => {
    const scene = sceneFor(CORE, TEMPLATE, "tick")
    scene.begin()

    expect(scene.totalTime).toBe(LEAD_TICKS + CORE.frames.length)

    scene.seekToTime(LEAD_TICKS)
    expect(scene.level.getBlock([1, 0, 0])?.state.get("lit")).toBe("true")
    expect(scene.level.getBlock([0, 0, 0])?.state.name).toBe("minecraft:stone")

    scene.seekToTime(LEAD_TICKS + 1)
    expect(scene.level.getBlock([0, 0, 0])?.state.name).toBe("minecraft:white_concrete")

    scene.seekToTime(LEAD_TICKS + 2)
    expect(scene.level.getBlock([1, 0, 0])?.state.get("lit")).toBe("false")
  })

  test("event mode holds the source for LEAD_TICKS then spaces effective events", () => {
    const scene = sceneFor(CORE, TEMPLATE, "event")
    scene.begin()

    const frames = eventFrames(STEPS)
    // The ineffective query shares the frame of the write before it.
    expect(frames).toEqual([
      LEAD_TICKS + 1,
      LEAD_TICKS + 10,
      LEAD_TICKS + 10,
      LEAD_TICKS + 19,
      LEAD_TICKS + 28,
    ])
    expect(scene.totalTime).toBe(LEAD_TICKS + 28)

    scene.seekToTime(LEAD_TICKS)
    // Source state: no write applied yet, but the section exists.
    expect(scene.level.getBlock([0, 0, 0])?.state.name).toBe("minecraft:stone")
    expect(scene.level.getBlock([1, 0, 0])?.state.get("lit")).toBe("false")

    // `seek(frames[i])` shows the world right after step `i`.
    scene.seekToTime(frames[0]!)
    expect(scene.level.getBlock([1, 0, 0])?.state.get("lit")).toBe("false")

    scene.seekToTime(frames[2]!)
    expect(scene.level.getBlock([1, 0, 0])?.state.get("lit")).toBe("true")
    expect(scene.level.getBlock([0, 0, 0])?.state.name).toBe("minecraft:stone")

    // The gap before a step holds the picture of the step before it.
    scene.seekToTime(frames[3]! - 1)
    expect(scene.level.getBlock([0, 0, 0])?.state.name).toBe("minecraft:stone")

    scene.seekToTime(frames[3]!)
    expect(scene.level.getBlock([0, 0, 0])?.state.name).toBe("minecraft:white_concrete")

    scene.seekToTime(frames[4]!)
    expect(scene.level.getBlock([1, 0, 0])?.state.get("lit")).toBe("false")
  })

  test("event frames pause when the game tick advances, longer for skipped ticks, capped", () => {
    expect(
      eventFrames([stepAt(0), stepAt(0), stepAt(1), stepAt(2, false), stepAt(15), stepAt(60)]),
    ).toEqual([
      LEAD_TICKS + 1,
      LEAD_TICKS + 10,
      // Next tick: the event gap plus the base pause.
      LEAD_TICKS + 37,
      LEAD_TICKS + 37,
      // Tick 1 to 15 skips 13 ticks: 18 + 13.
      LEAD_TICKS + 77,
      // Tick 15 to 60: 18 + 44 caps at 45.
      LEAD_TICKS + 131,
    ])
  })

  test("event frames dwell only on paced steps; the tick pause waits for a paced one", () => {
    expect(eventFrames([stepAt(0), stepAt(0), stepAt(1), stepAt(1)], new Set([0, 3]))).toEqual([
      LEAD_TICKS + 1,
      LEAD_TICKS + 2,
      LEAD_TICKS + 3,
      LEAD_TICKS + 30,
    ])
  })

  test("event frames pause longer when the next paced event is on another block", () => {
    const at = (pos: Pos | null): Step => ({ ...stepAt(0), pos })
    expect(
      eventFrames([at([0, 0, 0]), at([0, 0, 0]), at(null), at([1, 0, 0]), at([1, 0, 0])]),
    ).toEqual([
      LEAD_TICKS + 1,
      LEAD_TICKS + 10,
      // A step without a block keeps the last block.
      LEAD_TICKS + 19,
      LEAD_TICKS + 34,
      LEAD_TICKS + 43,
    ])
  })

  test("note colours cover all 25 tunings", () => {
    expect(NOTE_COLORS).toHaveLength(25)
    expect(NOTE_COLORS.every((color) => /^#[0-9a-f]{6}$/.test(color))).toBe(true)
    expect(NOTE_COLORS[0]).toBe(NOTE_COLORS[24])
    expect(noteColor(0)).toBe(NOTE_COLORS[0])
    expect(noteColor(24)).toBe(NOTE_COLORS[24])
    expect(noteColor(-3)).toBe(NOTE_COLORS[0])
    expect(noteColor(99)).toBe(NOTE_COLORS[24])
  })
})

describe("ponder branch loaders", () => {
  test("door halves load the steps and view of the half being played", async () => {
    const restore = serve({
      [`${LOWER_TRACK.steps.sha256}/steps.json`]: LOWER_STEPS,
      [`${UPPER_TRACK.steps.sha256}/steps.json`]: UPPER_STEPS,
      [`${LOWER_TRACK.view.sha256}/view.json`]: LOWER_VIEW,
      [`${UPPER_TRACK.view.sha256}/view.json`]: UPPER_VIEW,
    })
    try {
      const branch = doorBranch()
      expect(await loadBranchSteps(ROOT, branch)).toEqual(LOWER_STEPS)
      expect(await loadBranchSteps(ROOT, branch, "upper")).toEqual(UPPER_STEPS)
      expect(await loadBranchView(ROOT, branch)).toEqual(LOWER_VIEW)
      expect(await loadBranchView(ROOT, branch, "upper")).toEqual(UPPER_VIEW)
    } finally {
      restore()
    }
  })

  test("a single-track branch serves the lower half and rejects the upper one", async () => {
    const restore = serve({
      [`${TRACK.steps.sha256}/steps.json`]: LOWER_STEPS,
      [`${TRACK.view.sha256}/view.json`]: LOWER_VIEW,
    })
    try {
      const branch = singleTrackBranch()
      expect(await loadBranchSteps(ROOT, branch)).toEqual(LOWER_STEPS)
      expect(await loadBranchView(ROOT, branch, "lower")).toEqual(LOWER_VIEW)
      await expect(loadBranchSteps(ROOT, branch, "upper")).rejects.toThrow(
        `${ROOT}: upper steps is missing`,
      )
      await expect(loadBranchView(ROOT, branch, "upper")).rejects.toThrow(
        `${ROOT}: upper view is missing`,
      )
    } finally {
      restore()
    }
  })
})
