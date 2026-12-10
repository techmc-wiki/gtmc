import type { EntityLink, PonderStoryBoard, SectionLink } from "../api"
import type { PonderResources } from "../assets/resources"
import type { LocalizedText } from "../i18n"
import type { StructureTemplate } from "../nbt/structure"
import { PonderLevel } from "../world/level"
import { Selection } from "../world/selection"
import { createSceneBuilder } from "./builder"
import type { InputWindowElement } from "./elements/input-window"
import type { ItemEntityElement } from "./elements/item-entity"
import { Outliner } from "./elements/outliner"
import { ParticleSystem } from "./elements/particles"
import type { TextWindowElement } from "./elements/text-window"
import { WorldSectionElement } from "./elements/world-section"
import type { PonderInstruction } from "./instruction"
import { LerpedFloat } from "./lerped-float"
import { SceneRandom } from "./random"
import { SceneBuildingUtil } from "./util"

export type SceneElement =
  | WorldSectionElement
  | TextWindowElement
  | InputWindowElement
  | ItemEntityElement

export interface BasePlate {
  offsetX: number
  offsetZ: number
  size: number
}

/**
 * `orthographic` is Ponder's GUI camera around the base plate. `perspective` is the
 * Litematica viewer's camera: a 50° lens framing the level's bounds, starting from the
 * south-east and looking down.
 */
export type Projection = "orthographic" | "perspective"

/** Starting `[xRotation, yRotation]` in degrees for each projection. */
const START_ROTATION: Record<Projection, readonly [number, number]> = {
  orthographic: [-35, 145],
  // Toward the viewer along (1, 0.8, 1), as the Litematica viewer frames a schematic.
  perspective: [-29.5, -45],
}

/**
 * One playable Ponder scene.
 *
 * The scene owns the mutable level, the active instruction schedule, all
 * animated elements and the camera rotations. `begin()` rewinds it to the
 * start; `tick()` advances it one simulation tick. Rendering is entirely
 * outside this class: camera, overlay and meshing read the public state.
 */
export class PonderScene {
  readonly id: string
  title: LocalizedText = ""
  readonly basePlate: BasePlate = { offsetX: 0, offsetZ: 0, size: 0 }
  scaleFactor = 1
  yOffset = 0
  hidePlatformShadow = false
  projection: Projection = "orthographic"

  readonly xRotation: LerpedFloat
  readonly yRotation: LerpedFloat

  schedule: PonderInstruction[] = []
  activeSchedule: PonderInstruction[] = []
  elements: SceneElement[] = []
  readonly links = new Map<string, SceneElement>()
  keyframes: number[] = []

  currentTime = 0
  totalTime = 0
  stoppedCounting = false
  finished = false
  skipping = false

  readonly level: PonderLevel
  readonly resources: PonderResources
  readonly outliner: Outliner
  readonly particles: ParticleSystem
  readonly rand = new SceneRandom()
  baseSection: WorldSectionElement

  private readonly template: StructureTemplate
  private sectionLinks = 0
  private entityLinks = 0

  constructor(template: StructureTemplate, resources: PonderResources, id = "") {
    this.id = id
    this.resources = resources
    this.template = template
    this.level = new PonderLevel(template)
    this.basePlate.size = template.size.x
    this.xRotation = new LerpedFloat(-35)
    this.yRotation = new LerpedFloat(145)
    this.outliner = new Outliner()
    this.particles = new ParticleSystem(this)
    this.baseSection = new WorldSectionElement(new Selection())
  }

  /** Rewinds the level, elements, timers and schedule to the scene's start. */
  begin(): void {
    this.level.reset(this.template)

    this.elements.length = 0
    this.links.clear()
    this.keyframes.length = 0
    this.outliner.clear()
    this.particles.clear()

    this.rand.reseed(1)
    const [xRotation, yRotation] = START_ROTATION[this.projection]
    this.xRotation.startWithValue(xRotation)
    this.yRotation.startWithValue(yRotation)

    this.currentTime = 0
    this.totalTime = 0
    this.finished = false
    this.stoppedCounting = false
    this.skipping = false

    this.baseSection = new WorldSectionElement(new Selection())
    this.baseSection.setVisible(true)
    this.baseSection.fade.startWithValue(1)
    this.elements.push(this.baseSection)

    this.activeSchedule = [...this.schedule]
    for (const instruction of this.activeSchedule) {
      instruction.reset(this)
      instruction.onScheduled(this)
    }
  }

  /** Advances the scene one tick, in Ponder's element-then-schedule order. */
  tick(): void {
    if (this.currentTime < this.totalTime) this.currentTime += 1

    this.xRotation.tickChaser()
    this.yRotation.tickChaser()
    for (const element of this.elements) element.tick(this)
    this.particles.tick()
    this.outliner.tick()

    const schedule = this.activeSchedule
    for (let i = 0; i < schedule.length;) {
      const instruction = schedule[i]
      instruction.tick(this)

      if (instruction.isComplete()) {
        schedule.splice(i, 1)
        if (instruction.isBlocking()) break
        continue
      }

      if (instruction.isBlocking()) break
      i += 1
    }

    if (schedule.length === 0) this.finished = true
  }

  /** Resets and fast-forwards; used by the timeline slider. */
  seekToTime(ticks: number): void {
    this.begin()
    this.skipping = true
    for (let i = 0; i < ticks; i += 1) this.tick()
    // Instructions after the last blocking one run on the tick that follows its
    // completion, which is outside the counted duration. Flush them so the
    // slider's endpoint matches the state reached by playing to the end.
    if (this.totalTime > 0 && ticks >= this.totalTime) {
      while (!this.finished) this.tick()
    }
    this.skipping = false
  }

  markKeyframe(offset = 0): void {
    this.keyframes.push(this.totalTime + offset)
  }

  stopCounting(): void {
    this.stoppedCounting = true
  }

  addElement(element: SceneElement): void {
    this.elements.push(element)
  }

  removeElement(element: SceneElement): void {
    const index = this.elements.indexOf(element)
    if (index !== -1) this.elements.splice(index, 1)
  }

  linkElement(link: SectionLink | EntityLink, element: SceneElement): void {
    this.links.set(link.id, element)
  }

  resolve(link: SectionLink | EntityLink): SceneElement | null {
    return this.links.get(link.id) ?? null
  }

  createSectionLink(): SectionLink {
    this.sectionLinks += 1
    return { id: `section-${this.sectionLinks}`, kind: "section" }
  }

  createEntityLink(): EntityLink {
    this.entityLinks += 1
    return { id: `entity-${this.entityLinks}`, kind: "entity" }
  }

  addInstruction(instruction: PonderInstruction): void {
    this.schedule.push(instruction)
  }
}

/**
 * Builds a scene from a storyboard and runs its program.
 *
 * The scene is not started: callers decide whether to `begin()` and tick it.
 */
export function createScene(
  storyBoard: PonderStoryBoard,
  template: StructureTemplate,
  resources: PonderResources,
  id = "",
): PonderScene {
  const scene = new PonderScene(template, resources, id)
  const util = new SceneBuildingUtil(template.size, resources)
  const builder = createSceneBuilder(scene, util)
  storyBoard.program(builder, util)
  return scene
}
