import type { NbtCompound } from "deepslate/nbt"

import type {
  DebugInstructions,
  EffectInstructions,
  EntityLink,
  InputElementBuilder,
  ItemEntityHandle,
  OverlayInstructions,
  ParticleEmitter,
  ParticleOptions,
  SceneBuilder,
  SceneContext,
  SectionLink,
  SpecialInstructions,
  TextElementBuilder,
  WorldInstructions,
} from "../api"
import { PonderError } from "../errors"
import type { LocalizedText } from "../i18n"
import {
  Vec3,
  type AABB,
  type BlockPosLike,
  type Direction,
  type Pointing,
  type PonderPalette,
  type Vec3Like,
  toBlockPos,
  toVec3,
} from "../math"
import type { PonderBlockState, BlockStateLike } from "../world/block-state"
import { parseBlockState } from "../world/block-state"
import { Selection } from "../world/selection"
import type { InputWindowElement } from "./elements/input-window"
import { InputWindowElement as InputWindowElementClass } from "./elements/input-window"
import { ItemEntityElement as ItemEntityElementClass } from "./elements/item-entity"
import type { TextWindowElement } from "./elements/text-window"
import { TextWindowElement as TextWindowElementClass } from "./elements/text-window"
import { WorldSectionElement } from "./elements/world-section"
import { simple } from "./instruction"
import { AnimateWorldSectionInstruction } from "./instructions/animate"
import { DelayInstruction } from "./instructions/delay"
import { DisplayWorldSectionInstruction } from "./instructions/display"
import { EmitParticlesInstruction } from "./instructions/emit-particles"
import { FadeOutOfSceneInstruction } from "./instructions/fade-out"
import { MarkAsFinishedInstruction } from "./instructions/finish"
import { InputInstruction } from "./instructions/input"
import { KeyframeInstruction } from "./instructions/keyframe"
import {
  AabbOutlineInstruction,
  ClusterOutlineInstruction,
  LineOutlineInstruction,
} from "./instructions/outline"
import { ReplaceBlocksInstruction } from "./instructions/replace-blocks"
import { RotateSceneInstruction } from "./instructions/rotate"
import { TextInstruction } from "./instructions/text"
import type { PonderScene } from "./scene"
import type { SceneBuildingUtil } from "./util"

/** Scene-wide defaults copied from Ponder's instruction scheduling. */
const DEFAULT_FADE_TICKS = 15

/** Builds a scene's public authoring surface around a populated scene. */
export function createSceneBuilder(scene: PonderScene, util: SceneBuildingUtil): SceneBuilder {
  return new SceneBuilderImpl(scene, util)
}

class SceneBuilderImpl implements SceneBuilder {
  private readonly keys = new WeakMap<PonderScene, number>()

  constructor(
    private readonly scene: PonderScene,
    private readonly util: SceneBuildingUtil,
  ) {}

  overlay(): OverlayInstructions {
    return new OverlayInstructionsImpl(this.scene, this)
  }

  world(): WorldInstructions {
    return new WorldInstructionsImpl(this.scene)
  }

  effects(): EffectInstructions {
    return new EffectInstructionsImpl(this.scene, this.util)
  }

  special(): SpecialInstructions {
    return {
      hideElement: (link, direction) => {
        this.scene.addInstruction(
          new FadeOutOfSceneInstruction(DEFAULT_FADE_TICKS, direction, link),
        )
      },
    }
  }

  debug(): DebugInstructions {
    return {
      enqueueCallback: (callback) => {
        this.scene.addInstruction(simple((scene) => callback(createSceneContext(scene))))
      },
    }
  }

  title(_sceneId: string, title: LocalizedText): void {
    this.scene.title = title
  }

  configureBasePlate(xOffset: number, zOffset: number, basePlateSize: number): void {
    const basePlate = this.scene.basePlate
    basePlate.offsetX = xOffset
    basePlate.offsetZ = zOffset
    basePlate.size = basePlateSize
  }

  scaleSceneView(factor: number): void {
    this.scene.scaleFactor = factor
  }

  removeShadow(): void {
    this.scene.hidePlatformShadow = true
  }

  usePerspective(): void {
    this.scene.projection = "perspective"
  }

  setSceneOffsetY(yOffset: number): void {
    this.scene.yOffset = yOffset
  }

  showBasePlate(): void {
    const { offsetX, offsetZ, size } = this.scene.basePlate
    this.world().showSection(
      this.util.select().cuboid([offsetX, 0, offsetZ], [size - 1, 0, size - 1]),
      "up",
    )
  }

  addInstruction(callback: (scene: SceneContext) => void): void {
    this.scene.addInstruction(simple((scene) => callback(createSceneContext(scene))))
  }

  idle(ticks: number): void {
    this.scene.addInstruction(new DelayInstruction(ticks))
  }

  idleSeconds(seconds: number): void {
    this.idle(Math.round(seconds * 20))
  }

  markAsFinished(): void {
    this.scene.addInstruction(new MarkAsFinishedInstruction())
  }

  rotateCameraY(degrees: number): void {
    this.scene.addInstruction(new RotateSceneInstruction(degrees))
  }

  addKeyframe(): void {
    this.scene.addInstruction(new KeyframeInstruction(false))
  }

  addLazyKeyframe(): void {
    this.scene.addInstruction(new KeyframeInstruction(true))
  }

  nextKey(prefix: string): string {
    const next = (this.keys.get(this.scene) ?? 0) + 1
    this.keys.set(this.scene, next)
    return `${prefix}-${next}`
  }
}

function createSceneContext(scene: PonderScene): SceneContext {
  return {
    getBlockState: (pos) => scene.level.getBlock(pos)?.state ?? null,
    setBlock: (pos, state) => {
      const target = toBlockPos(pos)
      scene.level.setBlock(target, parseBlockState(state, scene.resources))
      queueRedrawAt(scene, target)
    },
  }
}

function queueRedrawAt(scene: PonderScene, pos: BlockPosLike): void {
  const target = toBlockPos(pos)
  if (scene.baseSection.selection.test(target)) scene.baseSection.queueRedraw()
  for (const element of scene.elements) {
    if (element instanceof WorldSectionElement && element.selection.test(target)) {
      element.queueRedraw()
    }
  }
}

function queueRedrawAll(scene: PonderScene): void {
  scene.baseSection.queueRedraw()
  for (const element of scene.elements) {
    if (element instanceof WorldSectionElement) element.queueRedraw()
  }
}

// ---------------------------------------------------------------------------
// Overlay
// ---------------------------------------------------------------------------

class OverlayInstructionsImpl implements OverlayInstructions {
  constructor(
    private readonly scene: PonderScene,
    private readonly builder: SceneBuilderImpl,
  ) {}

  showText(duration: number): TextElementBuilder {
    const element = new TextWindowElementClass(this.builder.nextKey("text"))
    this.scene.addInstruction(new TextInstruction(element, duration))
    return new TextElementBuilderImpl(this.scene, element, null)
  }

  showOutlineWithText(selection: Selection, duration: number): TextElementBuilder {
    const element = new TextWindowElementClass(this.builder.nextKey("text"))
    element.pointAt = selection.getCenter()

    const outline = new ClusterOutlineInstruction({}, "white", selection, duration)

    this.scene.addInstruction(outline)
    this.scene.addInstruction(new TextInstruction(element, duration))
    return new TextElementBuilderImpl(this.scene, element, outline)
  }

  showControls(sceneSpace: Vec3Like, direction: Pointing, duration: number): InputElementBuilder {
    const element = new InputWindowElementClass(this.builder.nextKey("input"))
    element.sceneSpace = toVec3(sceneSpace)
    element.pointing = direction

    this.scene.addInstruction(new InputInstruction(element, duration))
    return new InputElementBuilderImpl(element)
  }

  chaseBoundingBoxOutline(
    color: PonderPalette,
    slot: unknown,
    boundingBox: AABB,
    duration: number,
  ): void {
    this.scene.addInstruction(new AabbOutlineInstruction(slot, color, boundingBox, duration))
  }

  showLine(color: PonderPalette, start: Vec3Like, end: Vec3Like, duration: number): void {
    this.scene.addInstruction(
      new LineOutlineInstruction({}, color, toVec3(start), toVec3(end), false, duration),
    )
  }

  showBigLine(color: PonderPalette, start: Vec3Like, end: Vec3Like, duration: number): void {
    this.scene.addInstruction(
      new LineOutlineInstruction({}, color, toVec3(start), toVec3(end), true, duration),
    )
  }

  showOutline(color: PonderPalette, slot: unknown, selection: Selection, duration: number): void {
    this.scene.addInstruction(new ClusterOutlineInstruction(slot, color, selection, duration))
  }
}

class TextElementBuilderImpl implements TextElementBuilder {
  constructor(
    private readonly scene: PonderScene,
    private readonly element: TextWindowElement,
    private readonly outline: ClusterOutlineInstruction | null,
  ) {}

  colored(color: PonderPalette): this {
    this.element.palette = color
    if (this.outline) this.outline.color = color
    return this
  }

  pointAt(vec: Vec3Like): this {
    this.element.pointAt = toVec3(vec)
    return this
  }

  independent(y = 0): this {
    this.element.independentY = y
    return this
  }

  text(text: LocalizedText, ...params: (string | number)[]): this {
    this.element.text = text
    this.element.params = params
    return this
  }

  placeNearTarget(): this {
    this.element.nearScene = true
    return this
  }

  attachKeyFrame(): this {
    this.scene.addInstruction(new KeyframeInstruction(true))
    return this
  }
}

class InputElementBuilderImpl implements InputElementBuilder {
  constructor(private readonly element: InputWindowElement) {}

  withItem(item: string): this {
    this.element.item = item
    return this
  }

  leftClick(): this {
    this.element.action = "left"
    return this
  }

  rightClick(): this {
    this.element.action = "right"
    return this
  }

  scroll(): this {
    this.element.action = "scroll"
    return this
  }

  whileSneaking(): this {
    this.element.modifier = "sneak"
    return this
  }

  whileCTRL(): this {
    this.element.modifier = "ctrl"
    return this
  }
}

// ---------------------------------------------------------------------------
// World
// ---------------------------------------------------------------------------

class WorldInstructionsImpl implements WorldInstructions {
  constructor(private readonly scene: PonderScene) {}

  private get resources() {
    return this.scene.resources
  }

  showSection(selection: Selection, fadeInDirection: Direction): void {
    this.scene.addInstruction(
      new DisplayWorldSectionInstruction(
        DEFAULT_FADE_TICKS,
        fadeInDirection,
        selection,
        "base",
        undefined,
      ),
    )
  }

  showSectionAndMerge(selection: Selection, fadeInDirection: Direction, link: SectionLink): void {
    this.scene.addInstruction(
      new DisplayWorldSectionInstruction(
        DEFAULT_FADE_TICKS,
        fadeInDirection,
        selection,
        link,
        undefined,
      ),
    )
  }

  glueBlockOnto(position: BlockPosLike, fadeInDirection: Direction, link: SectionLink): void {
    this.scene.addInstruction(
      new DisplayWorldSectionInstruction(
        DEFAULT_FADE_TICKS,
        fadeInDirection,
        new Selection([toBlockPos(position)]),
        link,
        undefined,
      ),
    )
  }

  showIndependentSection(selection: Selection, fadeInDirection: Direction): SectionLink {
    const link = this.scene.createSectionLink()
    this.scene.addInstruction(
      new DisplayWorldSectionInstruction(
        DEFAULT_FADE_TICKS,
        fadeInDirection,
        selection,
        null,
        link,
      ),
    )
    return link
  }

  showIndependentSectionImmediately(selection: Selection, neighbours?: Selection): SectionLink {
    const link = this.scene.createSectionLink()
    this.scene.addInstruction(
      simple((scene) => {
        const section = new WorldSectionElement(selection, neighbours)
        section.visible = true
        section.fade.startWithValue(1)
        scene.addElement(section)
        scene.linkElement(link, section)
      }),
    )
    return link
  }

  hideSection(selection: Selection, fadeOutDirection: Direction): void {
    const link = this.scene.createSectionLink()
    // The section that fades out is created at the same tick, so the base plate
    // stops showing the blocks immediately while the copy fades away.
    this.scene.addInstruction(
      simple((scene) => {
        scene.baseSection.erase(selection)
      }),
    )
    this.scene.addInstruction(
      new DisplayWorldSectionInstruction(0, fadeOutDirection, selection, null, link),
    )
    this.scene.addInstruction(
      new FadeOutOfSceneInstruction(DEFAULT_FADE_TICKS, fadeOutDirection, link),
    )
  }

  hideIndependentSection(link: SectionLink, fadeOutDirection: Direction): void {
    this.scene.addInstruction(
      new FadeOutOfSceneInstruction(DEFAULT_FADE_TICKS, fadeOutDirection, link),
    )
  }

  restoreBlocks(selection: Selection): void {
    this.scene.addInstruction(
      new ReplaceBlocksInstruction(
        selection,
        (_state, pos) => this.scene.level.templateBlock(pos)?.state ?? null,
        true,
        false,
        (pos) => this.scene.level.templateBlock(pos)?.nbt,
      ),
    )
  }

  makeSectionIndependent(selection: Selection): SectionLink {
    const link = this.scene.createSectionLink()
    this.scene.addInstruction(
      simple((scene) => {
        scene.baseSection.erase(selection)
        const section = new WorldSectionElement(selection)
        section.visible = true
        section.fade.startWithValue(1)
        scene.addElement(section)
        scene.linkElement(link, section)
      }),
    )
    return link
  }

  rotateSection(
    link: SectionLink,
    xRotation: number,
    yRotation: number,
    zRotation: number,
    duration: number,
  ): void {
    this.scene.addInstruction(
      new AnimateWorldSectionInstruction(
        link,
        "rotate",
        new Vec3(xRotation, yRotation, zRotation),
        duration,
      ),
    )
  }

  configureCenterOfRotation(link: SectionLink, anchor: Vec3Like): void {
    this.scene.addInstruction(
      simple((scene) => {
        const resolved = scene.resolve(link)
        if (!(resolved instanceof WorldSectionElement)) {
          throw new PonderError(`Unknown section link '${link.id}'`)
        }
        resolved.centerOfRotation = toVec3(anchor)
      }),
    )
  }

  moveSection(link: SectionLink, offset: Vec3Like, duration: number): void {
    this.scene.addInstruction(
      new AnimateWorldSectionInstruction(link, "move", toVec3(offset), duration),
    )
  }

  incrementBlockBreakingProgress(pos: BlockPosLike): void {
    const target = toBlockPos(pos)
    const key = target.key()

    this.scene.addInstruction(
      simple((scene) => {
        const progress = (scene.level.breakingProgress.get(key) ?? -1) + 1
        if (progress >= 8) {
          const old = scene.level.getBlock(target)
          if (old) scene.particles.spawnBlockDestroy(old.state, target)
          scene.level.setBlock(target, null)
          scene.level.breakingProgress.delete(key)
        } else {
          scene.level.breakingProgress.set(key, progress)
        }
        queueRedrawAll(scene)
      }),
    )
  }

  setBlocks(selection: Selection, state: BlockStateLike, spawnParticles: boolean): void {
    const parsed = this.parse(state)
    this.scene.addInstruction(
      new ReplaceBlocksInstruction(selection, () => parsed, true, spawnParticles),
    )
  }

  destroyBlock(pos: BlockPosLike): void {
    this.setBlock(pos, "air", true)
  }

  setBlock(pos: BlockPosLike, state: BlockStateLike, spawnParticles: boolean): void {
    const parsed = this.parse(state)
    this.scene.addInstruction(
      new ReplaceBlocksInstruction(
        new Selection([toBlockPos(pos)]),
        () => parsed,
        true,
        spawnParticles,
      ),
    )
  }

  replaceBlocks(selection: Selection, state: BlockStateLike, spawnParticles: boolean): void {
    const parsed = this.parse(state)
    this.scene.addInstruction(
      new ReplaceBlocksInstruction(selection, () => parsed, false, spawnParticles),
    )
  }

  modifyBlock(
    pos: BlockPosLike,
    fn: (state: PonderBlockState) => PonderBlockState,
    spawnParticles: boolean,
  ): void {
    this.modifyBlocks(new Selection([toBlockPos(pos)]), fn, spawnParticles)
  }

  cycleBlockProperty(pos: BlockPosLike, property: string): void {
    const target = toBlockPos(pos)
    this.scene.addInstruction(
      simple((scene) => {
        const block = scene.level.getBlock(target)
        if (!block) return

        const info = this.resources.getBlock(block.state.name)
        if (!info) throw new PonderError(`Unknown block '${block.state.name}'`)

        const values = info.properties[property]
        if (!values || values.length === 0) {
          throw new PonderError(`Unknown property '${property}' for block '${block.state.name}'`)
        }

        const current = block.state.get(property)
        const index = current === undefined ? -1 : values.indexOf(current)
        const next = values[(index + 1) % values.length]
        scene.level.setBlock(target, block.state.with(property, next), block.nbt)
        queueRedrawAll(scene)
      }),
    )
  }

  modifyBlocks(
    selection: Selection,
    fn: (state: PonderBlockState) => PonderBlockState,
    spawnParticles: boolean,
  ): void {
    this.scene.addInstruction(
      new ReplaceBlocksInstruction(
        selection,
        (state) => (state === null ? null : parseBlockState(fn(state), this.resources)),
        false,
        spawnParticles,
      ),
    )
  }

  toggleRedstonePower(selection: Selection): void {
    this.scene.addInstruction(
      simple((scene) => {
        let changed = false

        for (const pos of selection) {
          const block = scene.level.getBlock(pos)
          if (!block) continue

          let state = block.state
          const power = state.get("power")
          if (power !== undefined) state = state.with("power", power === "0" ? "15" : "0")

          const powered = state.get("powered")
          if (powered !== undefined) {
            state = state.with("powered", powered === "true" ? "false" : "true")
          }

          const lit = state.get("lit")
          if (lit !== undefined) state = state.with("lit", lit === "true" ? "false" : "true")

          if (state === block.state) continue
          scene.level.setBlock(pos, state, block.nbt)
          changed = true
        }

        if (changed) queueRedrawAll(scene)
      }),
    )
  }

  createItemEntity(location: Vec3Like, motion: Vec3Like, item: string): EntityLink {
    const link = this.scene.createEntityLink()
    this.scene.addInstruction(
      simple((scene) => {
        const entity = new ItemEntityElementClass(
          link.id,
          item,
          toVec3(location),
          toVec3(motion),
          scene.rand,
        )
        scene.addElement(entity)
        scene.linkElement(link, entity)
      }),
    )
    return link
  }

  modifyEntity(link: EntityLink, fn: (entity: ItemEntityHandle) => void): void {
    this.scene.addInstruction(
      simple((scene) => {
        const resolved = scene.resolve(link)
        if (resolved instanceof ItemEntityElementClass) fn(resolved.createHandle())
      }),
    )
  }

  modifyBlockEntityNBT(
    selection: Selection,
    blockEntityType: string,
    fn: (nbt: NbtCompound) => void,
    reDrawBlocks = true,
  ): void {
    const type = blockEntityType.includes(":") ? blockEntityType : `minecraft:${blockEntityType}`

    this.scene.addInstruction(
      simple((scene) => {
        let changed = false

        for (const pos of selection) {
          const block = scene.level.getBlock(pos)
          const nbt = block?.nbt
          if (!nbt || !nbt.has("id")) continue

          const id = nbt.getString("id")
          const normalized = id.includes(":") ? id : `minecraft:${id}`
          if (normalized !== type) continue

          fn(nbt)
          changed = true
        }

        if (changed && reDrawBlocks) queueRedrawAll(scene)
      }),
    )
  }

  private parse(state: BlockStateLike): PonderBlockState {
    return parseBlockState(state, this.resources)
  }
}

// ---------------------------------------------------------------------------
// Effects
// ---------------------------------------------------------------------------

class EffectInstructionsImpl implements EffectInstructions {
  constructor(
    private readonly scene: PonderScene,
    private readonly util: SceneBuildingUtil,
  ) {}

  emitParticles(
    location: Vec3Like,
    emitter: ParticleEmitter,
    amountPerCycle: number,
    cycles: number,
  ): void {
    this.scene.addInstruction(
      new EmitParticlesInstruction(toVec3(location), emitter, amountPerCycle, cycles),
    )
  }

  simpleParticleEmitter(particle: ParticleOptions, motion: Vec3Like): ParticleEmitter {
    return { particle, motion: toVec3(motion), withinBlockSpace: false }
  }

  particleEmitterWithinBlockSpace(particle: ParticleOptions, motion: Vec3Like): ParticleEmitter {
    return { particle, motion: toVec3(motion), withinBlockSpace: true }
  }

  indicateRedstone(pos: BlockPosLike): void {
    this.createRedstoneParticles(pos, 0xff0000, 10)
  }

  indicateSuccess(pos: BlockPosLike): void {
    this.createRedstoneParticles(pos, 0x80ffaa, 10)
  }

  createRedstoneParticles(pos: BlockPosLike, color: number, amount: number): void {
    this.emitParticles(
      this.util.vector().centerOf(pos),
      this.particleEmitterWithinBlockSpace({ type: "dust", color }, Vec3.ZERO),
      amount,
      2,
    )
  }
}
