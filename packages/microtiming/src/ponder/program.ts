import {
  DIRECTION_NORMAL,
  type PonderPalette,
  type SceneBuilder,
  type SceneBuildingUtil,
} from "@gtmc/ponder"

import type { Change, Core, IntroAddition, Pos, PresentationAddition } from "../wire"

/** Scene ticks a branch played with the fade lead spends before its first frame. */
export const SCENE_LEAD_TICKS = 16

/**
 * Scene ticks event mode spends on the source state before its first write.
 * Ponder creates a section on the tick after it is shown, so the first seek
 * must land on that tick for the source state to be visible.
 */
export const EVENT_LEAD_TICKS = 1

/** How long an intro text stays up; the run itself does not wait for it. */
const INTRO_TEXT_TICKS = SCENE_LEAD_TICKS * 2
/** How long an author outline stays up; outlines are non-blocking. */
const OUTLINE_TICKS = SCENE_LEAD_TICKS * 2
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

/** Whether a scene plays its entrance or continues a running run. */
export type SceneLead = "fade" | "instant"

export type EmitOptions = {
  lead?: SceneLead
}

/** Scene ticks before the entry state in tick mode, for mapping a tick index onto a seek. */
export function leadTicks(lead: SceneLead): number {
  return lead === "fade" ? SCENE_LEAD_TICKS : 1
}

/**
 * Emits one branch as a scene program.
 *
 * Tick mode squashes a game tick into one scene tick. With the fade lead the
 * entrance fade and its hold occupy the lead, so the entry lands at
 * `SCENE_LEAD_TICKS`; the instant lead skips the fade and shows the entry after
 * one tick. Event mode spends `EVENT_LEAD_TICKS` on the source state, then
 * applies one recorded write per tick, so `seek(EVENT_LEAD_TICKS)` shows the
 * source and `seek(EVENT_LEAD_TICKS + k)` exactly the first `k` writes. Author
 * additions only add non-blocking instructions after the write they anchor to,
 * keeping both timings exact.
 */
export function emitBranch(
  builder: SceneBuilder,
  util: SceneBuildingUtil,
  core: Core,
  mode: PlayMode,
  // Ponder resolves localized text at render time, so the locale is not needed here.
  _locale: string,
  intro: readonly IntroAddition[],
  presentation: readonly PresentationAddition[],
  boundsMin: Pos,
  options: EmitOptions = {},
): void {
  const lead = options.lead ?? "fade"
  // Ponder's platform is an authoring call; without it only the plate shadow renders.
  builder.showBasePlate()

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
    if (lead === "fade") {
      builder.world().showSection(util.select().everywhere(), "up")
      // `showSection`'s fade instruction is non-blocking, so it adds no scene time;
      // this hold spends exactly the fade's fifteen ticks on the source state.
      builder.idle(SCENE_LEAD_TICKS - 1)
    } else {
      builder.world().showIndependentSectionImmediately(util.select().everywhere())
    }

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

  builder.world().showIndependentSectionImmediately(util.select().everywhere())
  announceThrough(0)
  // Ponder creates the section on the tick after it is shown, so hold the
  // source state for the lead before the first write.
  builder.idle(EVENT_LEAD_TICKS)

  let writeIndex = 0
  const applyWrite = (change: Change): void => {
    const pos: Pos = [
      change.pos[0] - boundsMin[0],
      change.pos[1] - boundsMin[1],
      change.pos[2] - boundsMin[2],
    ]
    // Event mode has no motion to animate, so a moving cell shows the block it carries.
    builder
      .world()
      .setBlock(pos, change.renderData?.pushedState ?? change.state ?? "minecraft:air", false)
    writeIndex += 1
    announceThrough(writeIndex)
    builder.idle(1)
  }

  for (const change of core.entryFrame.writes) applyWrite(change)
  for (const frame of core.frames) {
    for (const change of frame.writes) applyWrite(change)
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
