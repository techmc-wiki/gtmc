import { describe, expect, it } from "vite-plus/test"

import { compile, objectPath } from "../src/index"
import { canonicalJson, type Sha } from "../src/wire"
import { branchFor, childrenOf, compileGraph, expectCode, trackOf } from "./helpers"
import { json, litematic } from "./litematic"

const B: [number, number, number] = [5, 65, 5]
const BUTTON = "minecraft:stone_button[face=floor,facing=north,powered=false]"
const PRESSED = "minecraft:stone_button[face=floor,facing=north,powered=true]"

/** USE-01: a floor stone button on stone at B, inside the domain [2,63,2]..[13,69,13]. */
const blueprint = litematic([
  {
    position: [5, 64, 5],
    size: [1, 2, 1],
    palette: ["minecraft:air", "minecraft:stone", BUTTON],
    block: (_x, y) => (y === 0 ? 1 : 2),
  },
])
const bounds = { min: [2, 63, 2], max: [13, 69, 13] }
const press = { press: { type: "button", at: B } }

function build(sidecar: object, bp = blueprint) {
  return compileGraph({
    blueprint: bp,
    sidecar: json({ bounds, actions: press, ...sidecar }),
  })
}

describe("button press cycle (USE-01)", () => {
  const pub = build({
    defaultRoot: "ready",
    nodes: { ready: { on: { press: { ticks: 20, to: "ready" } } } },
  })
  const { manifest } = pub
  const [branch] = Object.values(manifest.branches)
  const { core, events, durationGt } = trackOf(pub, branch!)

  it("returns to the cold root as a self-loop drawn from the blueprint", () => {
    expect(Object.keys(manifest.nodes)).toEqual([manifest.defaultRootNodeId])
    expect(branch!.sourceNodeId).toBe(manifest.defaultRootNodeId)
    expect(branch!.targetNodeId).toBe(manifest.defaultRootNodeId)
    expect(manifest.nodes[manifest.defaultRootNodeId]!.snapshot).toEqual({
      kind: "snapshot",
      object: { sha256: expect.any(String), bytes: expect.any(Number) },
    })
    expect(durationGt).toBe(20)
  })

  it("shows the press at entry and the release on the 20th tick only", () => {
    expect(core.entryFrame.delta).toEqual([{ pos: B, state: PRESSED }])
    core.frames.slice(0, 19).forEach((f) => expect(f.delta).toEqual([]))
    expect(core.frames[19]!.delta).toEqual([{ pos: B, state: BUTTON }])
  })

  it("orders the press as W(B,3), NC(B), PP(B), NC(B), NC(B below), TT+(B,20,0)", () => {
    const action = events.entryFrame[0]!
    expect(action.kind).toBe("action.begin")
    const steps = childrenOf(events.entryFrame, action).map((e) =>
      e.kind === "nc.call"
        ? `nc ${e.updateCore} ${e.callSite} ${e.sourceBlock}`
        : e.kind === "pp.call"
          ? `pp ${e.directionFromCore}`
          : e.kind,
    )
    expect(steps).toEqual([
      "world.write",
      "nc 5,65,5 set_block_state minecraft:stone_button",
      "pp west",
      "pp east",
      "pp north",
      "pp south",
      "pp down",
      "pp up",
      "nc 5,65,5 other minecraft:stone_button",
      "nc 5,64,5 other minecraft:stone_button",
      "tileTick.enqueue",
    ])
    const enqueue = events.entryFrame.find((e) => e.kind === "tileTick.enqueue")!
    expect(enqueue.kind === "tileTick.enqueue" && enqueue.item).toEqual({
      pos: B,
      block: "minecraft:stone_button",
      triggerTick: 20,
      priority: 0,
      subTickOrder: 0,
    })
    const release = events.frames[19]!
    expect(release.map((e) => e.kind).slice(0, 2)).toEqual([
      "tileTick.dequeue",
      "tileTick.execute.begin",
    ])
    expect(release[0]!.fromEventId).toEqual([0, enqueue.seq])
    expect(release.some((e) => e.kind === "tileTick.enqueue")).toBe(false)
  })

  it("delivers the six-way NC responses in west, east, down, up, north, south order", () => {
    const call = events.entryFrame.find((e) => e.kind === "nc.call")!
    const responded = childrenOf(events.entryFrame, call)
      .filter((e) => e.kind === "nc.respond.begin")
      .map((e) => e.kind === "nc.respond.begin" && e.directionFromCore)
    expect(responded).toEqual(["west", "east", "down", "up", "north", "south"])
  })

  it("is byte-identical across builds", () => {
    const again = build({
      defaultRoot: "ready",
      nodes: { ready: { on: { press: { ticks: 20, to: "ready" } } } },
    })
    expect(again.manifestRef).toEqual(pub.manifestRef)
  })

  it("runs a quiet edge until the release empties every queue", () => {
    const quiet = build({
      defaultRoot: "ready",
      nodes: { ready: { on: { press: { to: "ready" } } } },
    })
    const b = Object.values(quiet.manifest.branches)[0]!
    expect(b.end).toBe("quiet")
    expect("track" in b && b.track.durationGt).toBe(20)
  })
})

describe("a fixed cut that carries the pending release", () => {
  const pub = build({
    defaultRoot: "ready",
    nodes: {
      ready: { on: { press: { ticks: 1, to: "pressed" } } },
      pressed: { next: { ticks: 19, to: "ready" } },
    },
  })
  const { manifest } = pub
  const branches = Object.values(manifest.branches)
  const auto = branches.find((b) => b.sourceNodeId !== manifest.defaultRootNodeId)!

  it("restores the waiting tick from the checkpoint and releases on its 19th tick", () => {
    expect(branches).toHaveLength(2)
    expect(auto.targetNodeId).toBe(manifest.defaultRootNodeId)
    const { core, events } = trackOf(pub, auto)
    expect(core.entryFrame).toEqual({ delta: [], writes: [], effects: [] })
    expect(events.entryFrame).toEqual([])
    expect(core.frames[18]!.delta).toEqual([{ pos: B, state: BUTTON }])
    const dequeue = events.frames[18]![0]!
    expect(dequeue.kind).toBe("tileTick.dequeue")
    expect(dequeue.fromEventId).toEqual({ origin: "checkpoint" })
    expect(dequeue.kind === "tileTick.dequeue" && dequeue.item.triggerTick).toBe(19)
  })

  it("publishes the pressed state as its own snapshot", () => {
    const pressed = manifest.nodes[auto.sourceNodeId]!
    expect(pressed.snapshot.kind).toBe("snapshot")
    expect("next" in pressed).toBe(true)
  })

  it("publishes every state as a snapshot object, one per distinct state", () => {
    const groups = new Map<string, Set<Sha>>()
    for (const [id, node] of Object.entries(manifest.nodes)) {
      const snapshot = node.snapshot
      expect(snapshot.kind).toBe("snapshot")
      if (snapshot.kind !== "snapshot") throw new Error("expected a snapshot")
      const state = canonicalJson(pub.snapshots.get(id)!.cells)
      const group = groups.get(state) ?? new Set<Sha>()
      group.add(snapshot.object.sha256)
      groups.set(state, group)
    }
    expect(groups.size).toBeGreaterThan(1)
    for (const group of groups.values()) expect(group.size).toBe(1)
    const cold = canonicalJson(pub.snapshots.get(manifest.defaultRootNodeId)!.cells)
    const coldShas = new Set<Sha>(
      Object.entries(manifest.nodes)
        .filter(([id]) => canonicalJson(pub.snapshots.get(id)!.cells) === cold)
        .map(([, node]) => {
          if (node.snapshot.kind !== "snapshot") throw new Error("expected a snapshot")
          return node.snapshot.object.sha256
        }),
    )
    expect(coldShas.size).toBe(1)
  })
})

it("publishes separate steps and view objects when both are empty", () => {
  const pub = build({
    defaultRoot: "ready",
    nodes: {
      ready: { on: { press: { ticks: 1, to: "pressed" } } },
      pressed: { next: { ticks: 1, to: "waiting" } },
      waiting: { stop: true },
    },
  })
  const auto = Object.values(pub.manifest.branches).find(
    (branch) => branch.sourceNodeId !== pub.manifest.defaultRootNodeId,
  )
  if (!auto || !("track" in auto)) throw new Error("expected a single automatic track")
  const { steps, view } = auto.track
  expect(steps).toEqual(view)
  for (const [kind, ref] of [
    ["steps", steps],
    ["view", view],
  ] as const) {
    const path = objectPath({ kind, sha256: ref.sha256 })
    const object = pub.objects.get(path)
    if (!object) throw new Error(`missing published object ${path}`)
    expect(object.kind).toBe(kind)
    expect(JSON.parse(new TextDecoder().decode(object.bytes))).toEqual([])
  }
})

describe("build diagnostics", () => {
  it("rejects an edge whose end state differs from its declared target", () => {
    const error = expectCode(
      () =>
        build({
          defaultRoot: "ready",
          nodes: { ready: { on: { press: { ticks: 1, to: "ready" } } } },
        }),
      "E_TARGET_STATE_MISMATCH",
    )
    expect(error.details.firstDifference).toBe("blockTicks.length: 0 ≠ 1")
  })

  it("rejects an action on a block of another type", () => {
    const error = expectCode(
      () =>
        compile({
          blueprint,
          sidecar: json({
            bounds,
            defaultRoot: "a",
            actions: { press: { type: "button", at: [5, 64, 5] } },
            nodes: { a: { on: { press: { to: "a" } } } },
          }),
        }),
      "E_ACTION_TARGET",
    )
    expect(error.details.reason).toBe("type_mismatch")
  })

  it("rejects an action outside the domain", () => {
    expectCode(
      () =>
        compile({
          blueprint,
          sidecar: json({
            bounds: { min: [2, 63, 2], max: [4, 69, 4] },
            defaultRoot: "a",
            actions: press,
            nodes: { a: { on: { press: { to: "a" } } } },
          }),
        }),
      "E_ACTION_OUTSIDE",
    )
  })

  it("rejects declared nodes the default root never reaches", () => {
    expectCode(
      () =>
        build({
          defaultRoot: "ready",
          nodes: { ready: { on: { press: { to: "ready" } } }, lost: { stop: true } },
        }),
      "E_UNREACHABLE_NODE",
    )
  })

  it("loads a saved pressed button, which cannot be pressed again", () => {
    const pressedBlueprint = litematic([
      {
        position: [5, 64, 5],
        size: [1, 2, 1],
        palette: ["minecraft:air", "minecraft:stone", PRESSED],
        block: (_x, y) => (y === 0 ? 1 : 2),
      },
    ])
    const error = expectCode(
      () =>
        build(
          { defaultRoot: "ready", nodes: { ready: { on: { press: { to: "ready" } } } } },
          pressedBlueprint,
        ),
      "E_ACTION_TARGET",
    )
    expect(error.details.reason).toBe("already_powered")
  })

  it("drops pending scheduled ticks saved in the blueprint", () => {
    const withTicks = litematic([
      {
        position: [5, 64, 5],
        size: [1, 2, 1],
        palette: ["minecraft:air", "minecraft:stone", BUTTON],
        block: (_x, y) => (y === 0 ? 1 : 2),
        pendingTicks: 2,
      },
    ])
    const sidecar = { defaultRoot: "ready", nodes: { ready: { on: { press: { to: "ready" } } } } }
    const frames = (pub: ReturnType<typeof build>) =>
      trackOf(pub, branchFor(pub, pub.manifest.defaultRootNodeId, "press")).core.frames
    expect(frames(build(sidecar, withTicks))).toEqual(frames(build(sidecar)))
  })

  it("applies the interaction file's frameWorkLimit", () => {
    const error = expectCode(
      () =>
        build({
          defaultRoot: "ready",
          frameWorkLimit: 2,
          nodes: { ready: { on: { press: { to: "ready" } } } },
        }),
      "E_TICK_WORK_LIMIT",
    )
    expect(error.details.limit).toBe(2)
  })

  it("rejects an unsupported block inside the domain", () => {
    const odd = litematic([
      {
        position: [5, 64, 5],
        size: [1, 1, 1],
        palette: ["minecraft:air", "minecraft:jukebox[has_record=false]"],
        block: () => 1,
      },
    ])
    expectCode(
      () =>
        build({ defaultRoot: "ready", nodes: { ready: { on: { press: { to: "ready" } } } } }, odd),
      "E_UNSUPPORTED_MECHANISM",
    )
  })

  it("accepts a button supported only by the virtual floor", () => {
    const floating = litematic([
      { position: [5, 63, 5], size: [1, 1, 1], palette: ["minecraft:air", BUTTON], block: () => 1 },
    ])
    const pub = compileGraph({
      blueprint: floating,
      sidecar: json({
        bounds,
        defaultRoot: "ready",
        actions: { press: { type: "button", at: [5, 63, 5] } },
        nodes: { ready: { on: { press: { to: "ready" } } } },
      }),
    })
    expect(Object.keys(pub.manifest.branches)).toHaveLength(1)
  })
})

it("publishes the live inputs and cold display snapshot instead of a branch graph", () => {
  const sidecar = json({ mode: "live", bounds, actions: press })
  const { manifest, objects } = compile({ blueprint, sidecar })
  if (!("mode" in manifest)) throw new Error("expected a live publication")
  expect(manifest).toMatchObject({ mode: "live", bounds, actions: press })
  expect(
    objects.get(objectPath({ kind: "blueprint", sha256: manifest.blueprint.sha256 }))?.bytes,
  ).toEqual(blueprint)
  expect(
    objects.get(objectPath({ kind: "sidecar", sha256: manifest.sidecar.sha256 }))?.bytes,
  ).toEqual(sidecar)
  const snapshot = objects.get(
    objectPath({ kind: "snapshot", sha256: manifest.cold.object.sha256 }),
  )
  expect(JSON.parse(new TextDecoder().decode(snapshot?.bytes))).toEqual({
    cells: [
      { pos: [5, 64, 5], state: "minecraft:stone" },
      { pos: B, state: BUTTON },
    ],
  })
  expect(manifest).not.toHaveProperty("branches")
})
