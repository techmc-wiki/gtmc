import type { NbtCompound } from "deepslate/nbt"

import { PonderError } from "./errors"
import type { LocalizedText } from "./i18n"
import type { AABB, BlockPosLike, Direction, Pointing, PonderPalette, Vec3, Vec3Like } from "./math"
import type { SceneBuildingUtil } from "./scene/util"
import type { BlockStateLike, PonderBlockState } from "./world/block-state"
import type { Selection } from "./world/selection"

export type { BlockStateLike } from "./world/block-state"

export type ParticleOptions =
  | "flame"
  | "smoke"
  | "lava"
  | "bubble"
  | "happy_villager"
  | "note"
  | "poof"
  | { type: "dust"; color: number; scale?: number }
  | { type: "block"; state: BlockStateLike }

export interface ElementLink<K extends "section" | "entity"> {
  readonly id: string
  readonly kind: K
}

export type SectionLink = ElementLink<"section">
export type EntityLink = ElementLink<"entity">

export interface ParticleEmitter {
  readonly particle: ParticleOptions
  readonly motion: Vec3
  readonly withinBlockSpace: boolean
}

export interface SceneContext {
  getBlockState(pos: BlockPosLike): PonderBlockState | null
  setBlock(pos: BlockPosLike, state: BlockStateLike): void
}

export interface SceneBuilder {
  overlay(): OverlayInstructions
  world(): WorldInstructions
  effects(): EffectInstructions
  special(): SpecialInstructions
  debug(): DebugInstructions
  title(sceneId: string, title: LocalizedText): void
  configureBasePlate(xOffset: number, zOffset: number, basePlateSize: number): void
  scaleSceneView(factor: number): void
  removeShadow(): void
  /**
   * Renders with the Litematica viewer's perspective camera instead of Ponder's
   * orthographic one; see `Projection`. Base plate offsets and `yOffset` then do not
   * move the camera.
   */
  usePerspective(): void
  setSceneOffsetY(yOffset: number): void
  showBasePlate(): void
  addInstruction(callback: (scene: SceneContext) => void): void
  idle(ticks: number): void
  idleSeconds(seconds: number): void
  markAsFinished(): void
  rotateCameraY(degrees: number): void
  addKeyframe(): void
  addLazyKeyframe(): void
}

export interface OverlayInstructions {
  showText(duration: number): TextElementBuilder
  showOutlineWithText(selection: Selection, duration: number): TextElementBuilder
  showControls(sceneSpace: Vec3Like, direction: Pointing, duration: number): InputElementBuilder
  chaseBoundingBoxOutline(
    color: PonderPalette,
    slot: unknown,
    boundingBox: AABB,
    duration: number,
  ): void
  showLine(color: PonderPalette, start: Vec3Like, end: Vec3Like, duration: number): void
  showBigLine(color: PonderPalette, start: Vec3Like, end: Vec3Like, duration: number): void
  showOutline(color: PonderPalette, slot: unknown, selection: Selection, duration: number): void
}

export interface TextElementBuilder {
  colored(color: PonderPalette): this
  pointAt(vec: Vec3Like): this
  independent(y?: number): this
  text(text: LocalizedText, ...params: (string | number)[]): this
  placeNearTarget(): this
  attachKeyFrame(): this
}

export interface InputElementBuilder {
  withItem(item: string): this
  leftClick(): this
  rightClick(): this
  scroll(): this
  whileSneaking(): this
  whileCTRL(): this
}

export type ElementBuilderInputs = InputElementBuilder

export interface ItemEntityHandle {
  readonly position: Vec3
  readonly motion: Vec3
  readonly item: string
  setPosition(v: Vec3Like): void
  setMotion(v: Vec3Like): void
  setItem(id: string): void
  discard(): void
}

export interface WorldInstructions {
  showSection(selection: Selection, fadeInDirection: Direction): void
  showSectionAndMerge(selection: Selection, fadeInDirection: Direction, link: SectionLink): void
  glueBlockOnto(position: BlockPosLike, fadeInDirection: Direction, link: SectionLink): void
  showIndependentSection(selection: Selection, fadeInDirection: Direction): SectionLink
  /** `neighbours` outside the selection hide faces too, for a whole drawn as several sections. */
  showIndependentSectionImmediately(selection: Selection, neighbours?: Selection): SectionLink
  hideSection(selection: Selection, fadeOutDirection: Direction): void
  hideIndependentSection(link: SectionLink, fadeOutDirection: Direction): void
  restoreBlocks(selection: Selection): void
  makeSectionIndependent(selection: Selection): SectionLink
  rotateSection(
    link: SectionLink,
    xRotation: number,
    yRotation: number,
    zRotation: number,
    duration: number,
  ): void
  configureCenterOfRotation(link: SectionLink, anchor: Vec3Like): void
  moveSection(link: SectionLink, offset: Vec3Like, duration: number): void
  incrementBlockBreakingProgress(pos: BlockPosLike): void
  setBlocks(selection: Selection, state: BlockStateLike, spawnParticles: boolean): void
  destroyBlock(pos: BlockPosLike): void
  setBlock(pos: BlockPosLike, state: BlockStateLike, spawnParticles: boolean): void
  replaceBlocks(selection: Selection, state: BlockStateLike, spawnParticles: boolean): void
  modifyBlock(
    pos: BlockPosLike,
    fn: (state: PonderBlockState) => PonderBlockState,
    spawnParticles: boolean,
  ): void
  cycleBlockProperty(pos: BlockPosLike, property: string): void
  modifyBlocks(
    selection: Selection,
    fn: (state: PonderBlockState) => PonderBlockState,
    spawnParticles: boolean,
  ): void
  toggleRedstonePower(selection: Selection): void
  createItemEntity(location: Vec3Like, motion: Vec3Like, item: string): EntityLink
  modifyEntity(link: EntityLink, fn: (entity: ItemEntityHandle) => void): void
  modifyBlockEntityNBT(
    selection: Selection,
    blockEntityType: string,
    fn: (nbt: NbtCompound) => void,
    reDrawBlocks?: boolean,
  ): void
}

export interface EffectInstructions {
  emitParticles(
    location: Vec3Like,
    emitter: ParticleEmitter,
    amountPerCycle: number,
    cycles: number,
  ): void
  simpleParticleEmitter(particle: ParticleOptions, motion: Vec3Like): ParticleEmitter
  particleEmitterWithinBlockSpace(particle: ParticleOptions, motion: Vec3Like): ParticleEmitter
  indicateRedstone(pos: BlockPosLike): void
  indicateSuccess(pos: BlockPosLike): void
  createRedstoneParticles(pos: BlockPosLike, color: number, amount: number): void
}

export interface SpecialInstructions {
  hideElement(link: SectionLink, direction: Direction): void
}

export interface DebugInstructions {
  enqueueCallback(callback: (scene: SceneContext) => void): void
}

export interface PonderStoryBoard {
  readonly schematic: string
  readonly component?: string
  program(scene: SceneBuilder, util: SceneBuildingUtil): void
}

export type PonderSceneModule = PonderStoryBoard | readonly PonderStoryBoard[]

export function normalizeStoryBoards(value: unknown): PonderStoryBoard[] {
  const entries: readonly unknown[] = Array.isArray(value) ? value : [value]
  return entries.map((entry, i) => {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
      throw new PonderError(
        "Scene module must default-export a storyboard or an array of storyboards",
      )
    }
    if (
      !("schematic" in entry) ||
      typeof entry.schematic !== "string" ||
      !entry.schematic.endsWith(".nbt") ||
      /^(?:[/\\]|[a-z][a-z0-9+.-]*:)|[\\?#]/i.test(entry.schematic) ||
      [...entry.schematic].some((character) => character.charCodeAt(0) < 0x20)
    ) {
      throw new PonderError(`storyboard[${i}].schematic must be a relative .nbt path`)
    }
    if (!("program" in entry) || typeof entry.program !== "function") {
      throw new PonderError(`storyboard[${i}].program must be a function`)
    }
    return entry as PonderStoryBoard
  })
}
