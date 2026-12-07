import { describe, expect, it } from "vite-plus/test"

import { compile, type Publication, SimError } from "../src/index"
import type { Branch, Core, Events, Ref, TraceEvent } from "../src/wire"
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

function build(sidecar: object, bp = blueprint): Publication {
  return compile({
    blueprint: bp,
    sidecar: json({ version: 1, bounds, actions: press, ...sidecar }),
  })
}

function load<T>(pub: Publication, ref: Ref): T {
  return JSON.parse(new TextDecoder().decode(pub.objects.get(ref.sha256)!.bytes)) as T
}

function trackOf(pub: Publication, branch: Branch) {
  if (!("track" in branch)) throw new Error("expected a single track")
  return {
    core: load<Core>(pub, branch.track.core),
    events: load<Events>(pub, branch.track.events),
    durationGt: branch.track.durationGt,
  }
}

function childrenOf(frame: TraceEvent[], parent: TraceEvent) {
  return frame.filter((e) => e.parent?.[0] === parent.tick && e.parent[1] === parent.seq)
}

function expectCode(fn: () => unknown, code: string) {
  try {
    fn()
  } catch (error) {
    expect(error).toBeInstanceOf(SimError)
    expect((error as SimError).code).toBe(code)
    return error as SimError
  }
  throw new Error(`expected ${code}`)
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
    expect(manifest.nodes[manifest.defaultRootNodeId]!.snapshot).toEqual({ kind: "litematic" })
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
      "scheduled.enqueue",
    ])
    const enqueue = events.entryFrame.find((e) => e.kind === "scheduled.enqueue")!
    expect(enqueue.kind === "scheduled.enqueue" && enqueue.item).toEqual({
      pos: B,
      block: "minecraft:stone_button",
      triggerTick: 20,
      priority: 0,
      subTickOrder: 0,
    })
    const release = events.frames[19]!
    expect(release.map((e) => e.kind).slice(0, 2)).toEqual([
      "scheduled.dequeue",
      "tile.execute.begin",
    ])
    expect(release[0]!.fromEventId).toEqual([0, enqueue.seq])
    expect(release.some((e) => e.kind === "scheduled.enqueue")).toBe(false)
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
    expect(core.entryFrame).toEqual({ delta: [], effects: [] })
    expect(events.entryFrame).toEqual([])
    expect(core.frames[18]!.delta).toEqual([{ pos: B, state: BUTTON }])
    const dequeue = events.frames[18]![0]!
    expect(dequeue.kind).toBe("scheduled.dequeue")
    expect(dequeue.fromEventId).toEqual({ origin: "checkpoint" })
    expect(dequeue.kind === "scheduled.dequeue" && dequeue.item.triggerTick).toBe(19)
  })

  it("publishes the pressed state as its own snapshot", () => {
    const pressed = manifest.nodes[auto.sourceNodeId]!
    expect(pressed.snapshot.kind).toBe("snapshot")
    expect("next" in pressed).toBe(true)
  })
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
            version: 1,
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
            version: 1,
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

  it("rejects a pressed button in the cold blueprint", () => {
    const pressedBlueprint = litematic([
      {
        position: [5, 64, 5],
        size: [1, 2, 1],
        palette: ["minecraft:air", "minecraft:stone", PRESSED],
        block: (_x, y) => (y === 0 ? 1 : 2),
      },
    ])
    expectCode(
      () =>
        build(
          { defaultRoot: "ready", nodes: { ready: { on: { press: { to: "ready" } } } } },
          pressedBlueprint,
        ),
      "E_INITIAL_STATE_INCOMPLETE",
    )
  })

  it("rejects an unsupported block inside the domain", () => {
    const odd = litematic([
      {
        position: [5, 64, 5],
        size: [1, 1, 1],
        palette: ["minecraft:air", "minecraft:hopper[enabled=true,facing=down]"],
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
    const pub = compile({
      blueprint: floating,
      sidecar: json({
        version: 1,
        bounds,
        defaultRoot: "ready",
        actions: { press: { type: "button", at: [5, 63, 5] } },
        nodes: { ready: { on: { press: { to: "ready" } } } },
      }),
    })
    expect(Object.keys(pub.manifest.branches)).toHaveLength(1)
  })
})
