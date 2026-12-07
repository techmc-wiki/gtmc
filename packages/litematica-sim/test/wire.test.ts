import { describe, expect, it } from "vite-plus/test"

import { ArtifactInvalidError, decodeCore, decodeEvents } from "../src/wire"

const frame = { delta: [], effects: [] }
const event = (seq: number, extra: object) => ({
  tick: 1,
  seq,
  phase: "blockEvents",
  parent: null,
  updateEntryId: null,
  fromEventId: null,
  sourcePos: null,
  targetPos: [5, 65, 5],
  ...extra,
})
const key = { block: "minecraft:note_block", data: 0, eventType: 0, pos: [5, 65, 5] }

describe("artifact decoder", () => {
  it("accepts the spec's particle-only sidecar", () => {
    const fromCheckpoint = { fromEventId: { origin: "checkpoint" }, key }
    const events = {
      version: 1,
      kind: "events",
      entryFrame: [],
      frames: [
        [
          event(0, { kind: "blockEvent.dequeue", ...fromCheckpoint }),
          event(1, {
            kind: "blockEvent.execute.begin",
            ...fromCheckpoint,
            state: "minecraft:note_block[instrument=harp,note=0,powered=false]",
          }),
          event(2, { kind: "blockEvent.execute.end", ...fromCheckpoint, handled: true }),
        ],
      ],
    }
    expect(decodeEvents(events, 1).frames[0]).toHaveLength(3)
  })

  it.each([
    { handled: false },
    { handled: false, reason: "other" },
    { handled: true, reason: "missing_custom_sound" },
  ])("rejects inconsistent block callback result %j", (result) => {
    const links = { fromEventId: { origin: "checkpoint" }, key }
    const events = {
      version: 1,
      kind: "events",
      entryFrame: [],
      frames: [
        [
          event(0, { kind: "blockEvent.execute.begin", ...links, state: key.block }),
          event(1, { kind: "blockEvent.execute.end", ...links, ...result }),
        ],
      ],
    }
    expect(() => decodeEvents(events, 1)).toThrow(/\/reason:/)
  })

  it.each([
    [
      "an unknown field",
      () =>
        decodeCore({ version: 1, kind: "core", entryFrame: { ...frame, extra: 1 }, frames: [] }, 0),
    ],
    [
      "a frame count that disagrees with durationGt",
      () => decodeCore({ version: 1, kind: "core", entryFrame: frame, frames: [] }, 1),
    ],
    [
      "unsorted delta cells",
      () =>
        decodeCore(
          {
            version: 1,
            kind: "core",
            entryFrame: {
              delta: [
                { pos: [1, 0, 0], state: null },
                { pos: [0, 0, 0], state: null },
              ],
              effects: [],
            },
            frames: [],
          },
          0,
        ),
    ],
    [
      "a dangling parent",
      () =>
        decodeEvents(
          {
            version: 1,
            kind: "events",
            entryFrame: [],
            frames: [[event(0, { kind: "torch.burnout", parent: [1, 5] })]],
          },
          1,
        ),
    ],
    [
      "deferred work without an origin",
      () =>
        decodeEvents(
          {
            version: 1,
            kind: "events",
            entryFrame: [],
            frames: [[event(0, { kind: "blockEvent.dequeue", key })]],
          },
          1,
        ),
    ],
    [
      "an end without a begin",
      () =>
        decodeEvents(
          {
            version: 1,
            kind: "events",
            entryFrame: [],
            frames: [
              [
                event(0, {
                  kind: "blockEvent.execute.end",
                  key,
                  handled: true,
                  fromEventId: { origin: "checkpoint" },
                }),
              ],
            ],
          },
          1,
        ),
    ],
  ])("rejects %s", (_name, run) => {
    expect(run).toThrow(ArtifactInvalidError)
  })
})
