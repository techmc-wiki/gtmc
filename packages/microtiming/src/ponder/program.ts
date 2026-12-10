import {
  DIRECTION_NORMAL,
  type PonderPalette,
  type SceneBuilder,
  type SceneBuildingUtil,
} from "@gtmc/ponder"

import type { Change, Core, IntroAddition, Pos, PresentationAddition, Step } from "../wire"

/**
 * Scene ticks a branch spends on its source state before the first frame or
 * write. Ponder creates a section on the tick after it is shown, so the first
 * seek must land on that tick for the source state to be visible.
 */
export const LEAD_TICKS = 1

/** How long an intro text stays up; the run itself does not wait for it. */
const INTRO_TEXT_TICKS = 32
/** How long an author outline stays up; outlines are non-blocking. */
const OUTLINE_TICKS = 32
const OUTLINE_SLOT = "sim-presentation"
const PALETTES = [
  "white",
  "black",
  "red",
  "green",
  "blue",
  "slow",
  "medium",
  "fast",
  "input",
  "output",
] as const satisfies readonly PonderPalette[]

export type PlayMode = "tick" | "event"

/** Scene ticks between two paced events. */
const EVENT_GAP = 9
/** Extra scene ticks when a paced event is on a different block than the previous paced one. */
const BLOCK_PAUSE = 6
/** Extra scene ticks when a paced event advances the game tick: this, plus one per game tick skipped. */
const TICK_PAUSE = 18
const MAX_TICK_PAUSE = 45

/**
 * Scene time of each step in an event scene. The first effective event lands
 * right after the lead. A paced event (effective, and in `paced` when given)
 * lands `EVENT_GAP` after the previous event, plus `BLOCK_PAUSE` when its block
 * differs from the last paced event's, plus a pause when the game tick advances
 * since the last paced event, so a jump from tick 6 to 20 reads as one. An
 * effective event that is not paced takes a single scene tick, so its writes
 * still show in order. An ineffective event shares the time of the latest
 * effective event before it (or the lead, before any), so playback skips it
 * while seeking can still land on it.
 */
export function eventFrames(steps: readonly Step[], paced?: ReadonlySet<number>): number[] {
  let time = LEAD_TICKS
  let tick = 0
  let pos: Pos | null = null
  let first = true
  return steps.map((step, index) => {
    if (!step.effective) return time
    if (!first && paced !== undefined && !paced.has(index)) return (time += 1)
    const skipped = step.tick - tick
    const pause = skipped > 0 ? Math.min(TICK_PAUSE + skipped - 1, MAX_TICK_PAUSE) : 0
    const moved = pos !== null && step.pos !== null && step.pos.join() !== pos.join()
    time += (first ? 1 : EVENT_GAP) + (moved ? BLOCK_PAUSE : 0) + pause
    first = false
    tick = step.tick
    pos = step.pos ?? pos
    return time
  })
}

/**
 * Emits one branch as a scene program.
 *
 * The scene opens on the source state with no entrance, so a run continues
 * the picture the reader already sees. Tick mode shows the entry frame at
 * `LEAD_TICKS` and squashes each later game tick into one scene tick. Event
 * mode follows `eventFrames`: `seek(LEAD_TICKS)` shows the source and
 * `seek(eventFrames(steps, paced)[i])` the world right after `steps[i]`. Author
 * additions only add non-blocking instructions after the write they anchor
 * to, keeping both timings exact.
 */
export function emitBranch(
  builder: SceneBuilder,
  util: SceneBuildingUtil,
  core: Core,
  steps: readonly Step[],
  mode: PlayMode,
  // Ponder resolves localized text at render time, so the locale is not needed here.
  _locale: string,
  intro: readonly IntroAddition[],
  presentation: readonly PresentationAddition[],
  boundsMin: Pos,
  /** Event mode: the steps playback dwells on; omitted, every effective step. */
  paced?: ReadonlySet<number>,
): void {
  // No showBasePlate: it fades the floor layer in from below on top of the section shown
  // here, which reads as a dark slab under the structure.
  builder.removeShadow()
  builder.usePerspective()
  builder.world().showIndependentSectionImmediately(util.select().everywhere())

  for (const cue of intro) {
    if ("camera" in cue) {
      // The authoring API only rotates around Y; authored pitch stays unused until
      // the renderer supports it.
      builder.rotateCameraY(cue.camera.yaw)
    } else {
      builder.overlay().showText(INTRO_TEXT_TICKS).text(cue.text)
    }
  }

  const ordered = [...presentation].sort((a, b) => a.writes - b.writes)
  let nextPresentation = 0

  const emitPresentation = (addition: PresentationAddition): void => {
    if ("camera" in addition) {
      builder.rotateCameraY(addition.camera.yaw)
      return
    }
    if ("text" in addition) {
      builder.overlay().showText(addition.ticks).text(addition.text)
      return
    }
    const outlinePos: Pos = [
      addition.outline.pos[0] - boundsMin[0],
      addition.outline.pos[1] - boundsMin[1],
      addition.outline.pos[2] - boundsMin[2],
    ]
    const palette = PALETTES.find((candidate) => candidate === addition.outline.color) ?? "white"
    builder
      .overlay()
      .showOutline(palette, OUTLINE_SLOT, util.select().position(outlinePos), OUTLINE_TICKS)
  }

  const announceThrough = (writes: number): void => {
    while (nextPresentation < ordered.length && ordered[nextPresentation]!.writes <= writes) {
      emitPresentation(ordered[nextPresentation]!)
      nextPresentation += 1
    }
  }

  if (mode === "tick") {
    applyDelta(builder, util, core.entryFrame.delta, boundsMin)
    let cumulativeWrites = core.entryFrame.writes.length
    announceThrough(cumulativeWrites)
    builder.idle(1)

    for (const frame of core.frames) {
      applyDelta(builder, util, frame.delta, boundsMin)
      cumulativeWrites += frame.writes.length
      announceThrough(cumulativeWrites)
      builder.idle(1)
    }
    return
  }

  announceThrough(0)
  // Ponder creates the section on the tick after it is shown, so hold the
  // source state for the lead before the first write.
  builder.idle(LEAD_TICKS)

  const writes = [core.entryFrame.writes, ...core.frames.map((frame) => frame.writes)].flat()
  let applied = 0
  const applyThrough = (count: number): void => {
    for (; applied < count; applied += 1) {
      const change = writes[applied]!
      const pos: Pos = [
        change.pos[0] - boundsMin[0],
        change.pos[1] - boundsMin[1],
        change.pos[2] - boundsMin[2],
      ]
      // Event mode has no motion to animate, so a moving cell shows the block it carries.
      builder
        .world()
        .setBlock(pos, change.renderData?.pushedState ?? change.state ?? "minecraft:air", false)
    }
    announceThrough(applied)
  }

  const frames = eventFrames(steps, paced)
  let now = LEAD_TICKS
  for (const [index, step] of steps.entries()) {
    if (!step.effective) continue
    // Writes placed at `frame - 1` show from `frame` on; the gap holds the previous picture.
    const frame = frames[index]!
    if (frame - 1 > now) builder.idle(frame - 1 - now)
    applyThrough(step.writes)
    builder.idle(1)
    now = frame
  }
  if (applied < writes.length) {
    applyThrough(writes.length)
    builder.idle(1)
  }
}

/**
 * Applies one frame instantly, splitting moving cells into sections so their
 * displacement can be animated over the following tick.
 */
function applyDelta(
  builder: SceneBuilder,
  util: SceneBuildingUtil,
  delta: readonly Change[],
  boundsMin: Pos,
): void {
  for (const change of delta) {
    const pos: Pos = [
      change.pos[0] - boundsMin[0],
      change.pos[1] - boundsMin[1],
      change.pos[2] - boundsMin[2],
    ]
    if (change.renderData) {
      const { facing, progress, lastProgress } = change.renderData
      const normal = DIRECTION_NORMAL[facing]
      const travel = progress - lastProgress
      const link = builder.world().makeSectionIndependent(util.select().position(pos))
      builder
        .world()
        .moveSection(link, [normal[0] * travel, normal[1] * travel, normal[2] * travel], 1)
    }
    builder.world().setBlock(pos, change.state ?? "minecraft:air", false)
  }
}
