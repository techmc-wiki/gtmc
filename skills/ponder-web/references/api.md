# Ponder Web API reference

This is the authoring surface of `@gtmc/ponder`. It is renderer- and framework-agnostic; the
host project decides how a scene is loaded and displayed.

All coordinates are block coordinates in the structure. The structure's `size` is
`[x, y, z]`, and valid positions are `0 … size-1`. Y is up. A block position passed as a tuple
is `[x, y, z]`.

## 1. Scene module

```ts
import type { PonderStoryBoard, SceneBuilder, SceneBuildingUtil } from "@gtmc/ponder"

const first = {
  schematic: "./machine.nbt",
  component: "minecraft:observer",
  program(scene, util) {},
} satisfies PonderStoryBoard

export default [first]
```

```ts
interface PonderStoryBoard {
  readonly schematic: string
  readonly component?: string
  program(scene: SceneBuilder, util: SceneBuildingUtil): void
}

type PonderSceneModule = PonderStoryBoard | readonly PonderStoryBoard[]
```

Rules enforced by the build/authoring layer:

- `schematic` is a relative path ending in `.nbt`. It is resolved from the scene file.
- `program` must be a function.
- The module default-exports a storyboard or an array of storyboards.
- Type stripping removes type-only imports. Any runtime `import`, `import(...)`, `require(...)`
  or `export … from` is rejected.
- Block ids must be vanilla (`minecraft:` namespace, or no namespace). Unknown blocks can be
  allowed when reading a structure, but authoring APIs parse with `allowUnknown: false`.

`normalizeStoryBoards(value)` is exported from the package root. The Node-only authoring entry
(`@gtmc/ponder/authoring`) exports `compileSceneModule`, `PONDER_SCENE_FILE_RE` and
`validateStoryBoard(storyBoard, nbtBytes, resources)`, which runs a scene headlessly and returns
`{ errors, warnings }`.

## 2. Timing

The runtime advances at **20 ticks per second**.

- Blocking instructions extend `totalTime`: `idle`, `idleSeconds`, and `markAsFinished` when it
  is reached.
- Non-blocking instructions run alongside the following idles: text, outlines, section fades,
  block changes, particles, item entities, camera rotation, keyframes.
- `scene.currentTime` advances only while below `totalTime`.
- Back-to-back non-blocking instructions execute on the same tick; use `idle()` between them to
  stagger their start.
- `seekToTime(t)` calls `begin()` and ticks `t` times with particle spawning suppressed, so
  seeking is deterministic.
- Storyboards run once, at scene construction. Do not put stateful logic there; use builder
  callbacks or `addInstruction` for work that must happen at a specific tick.

Common durations: 5 ticks = 0.25 s, 10 = 0.5 s, 15 = 0.75 s, 20 = 1 s, 40 = 2 s, 60 = 3 s,
80 = 4 s.

## 3. SceneBuilder

```ts
interface SceneBuilder {
  overlay(): OverlayInstructions
  world(): WorldInstructions
  effects(): EffectInstructions
  special(): SpecialInstructions
  debug(): DebugInstructions

  title(sceneId: string, title: LocalizedText): void
  configureBasePlate(xOffset: number, zOffset: number, basePlateSize: number): void
  scaleSceneView(factor: number): void
  removeShadow(): void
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
```

- `title`: stable id + localized text. Always call it.
- `configureBasePlate`: offsets and size of the platform, in blocks. Default is the structure's
  x-size, no offset. Use it when the interesting area is smaller than the structure or not
  centered. The camera and shadow follow it.
- `scaleSceneView`: zoom. `1` is default; `0.5` zooms out, `2` zooms in. Use it for very large
  builds, not as a transition.
- `removeShadow`: removes the platform shadow. Rarely needed.
- `setSceneOffsetY`: raises or lowers the scene relative to the plate.
- `showBasePlate`: reveals the platform selection immediately.
- `addInstruction(cb)`: runs `cb` once when the schedule reaches it. The callback gets
  `{ getBlockState(pos), setBlock(pos, state) }`. Use it for arbitrary one-shot logic.
- `idle(n)`: blocking wait of `n` ticks. `idleSeconds(s)` is `idle(s*20)`.
- `markAsFinished()`: stops the scene at this point. Place it after the final hold.
- `rotateCameraY(deg)`: eases the scene's Y rotation by `deg`. Positive/negative turn opposite
  ways. It is slow; follow with a hold. Avoid unless the new side shows new information.
- `addKeyframe()`: marks the current `totalTime`. `addLazyKeyframe()` adds 6 ticks first, so the
  frame shows the action rather than its setup.

`SceneContext` is the callback interface:

```ts
interface SceneContext {
  getBlockState(pos: BlockPosLike): PonderBlockState | null
  setBlock(pos: BlockPosLike, state: BlockStateLike): void
}
```

## 4. SceneBuildingUtil

```ts
scene util = new SceneBuildingUtil(size, registry?)
```

The builder passes the structure's size, so you never construct it yourself.

### select()

All methods return a `Selection`. `add`, `substract` (Ponder's spelling) and `copy` return new
selections.

```ts
util.select().everywhere()
util.select().position([2, 1, 3])
util.select().position(2, 1, 3)
util.select().fromTo([0, 1, 0], [4, 1, 4])
util.select().fromTo(0, 1, 0, 4, 1, 4)     // inclusive at both ends
util.select().column(2, 3)                 // full y column at x=2, z=3
util.select().layer(0)                     // full x/z plane at y=0
util.select().layersFrom(1)               // y=1 to top
util.select().layers(1, 3)                 // three layers starting at y=1
util.select().cuboid([0, 1, 0], [4, 0, 4]) // from origin to origin+extent, inclusive
util.select().fromTo(0, 1, 0, 5, 1, 5).substract(util.select().position(2, 1, 2))
```

`cuboid(origin, extent)` ends at `origin + extent`. It is not an exclusive size.

### vector()

```ts
util.vector().centerOf(2, 1, 3)                 // [2.5, 1.5, 3.5]
util.vector().topOf(2, 1, 3)                    // [2.5, 2, 3.5]
util.vector().blockSurface(pos, "up", 0.05)     // center + normal*(0.5+margin)
util.vector().of(0, 0.2, 0)
```

### grid()

```ts
util.grid().at(2, 1, 3)  // BlockPos
util.grid().zero()       // [0, 0, 0]
```

### helpers that avoid class imports

```ts
util.block("minecraft:redstone_lamp[lit=true]") // PonderBlockState
util.aabb([0, 0, 0], [1, 1, 1])                 // AABB
```

## 5. Block states

Block-state strings use vanilla syntax:

```
minecraft:redstone_lamp[lit=true]
stone
lever[face=floor,facing=east,powered=false]
oak_stairs[facing=north,half=bottom,shape=straight,waterlogged=false]
```

- The namespace defaults to `minecraft`.
- Missing properties are filled with the block's defaults.
- Property names and values are validated. Errors are author-facing and thrown at build time
  when the builder parses the string.
- Non-`minecraft` namespaces are rejected by the authoring parser. Structures may contain mod
  blocks; they load as unknown and render empty.

`PonderBlockState` is immutable:

```ts
const state = util.block("minecraft:lever[face=floor,facing=east,powered=false]")
state.get("facing")                 // "east"
state.with("powered", true)        // new state
state.with("facing", "north")      // new state
state.name                         // "minecraft:lever"
state.properties                   // readonly record
state.toString()
```

`modifyBlock`/`modifyBlocks` callbacks receive a `PonderBlockState` and must return one. Use
`.with(...)`; do not mutate.

## 6. WorldInstructions

```ts
interface WorldInstructions {
  showSection(selection: Selection, fadeInDirection: Direction): void
  showSectionAndMerge(selection, fadeInDirection, link: SectionLink): void
  glueBlockOnto(position: BlockPosLike, fadeInDirection, link: SectionLink): void
  showIndependentSection(selection, fadeInDirection): SectionLink
  showIndependentSectionImmediately(selection): SectionLink
  hideSection(selection, fadeOutDirection): void
  hideIndependentSection(link: SectionLink, fadeOutDirection): void
  restoreBlocks(selection: Selection): void
  makeSectionIndependent(selection: Selection): SectionLink

  rotateSection(link, xRotation, yRotation, zRotation, duration): void
  configureCenterOfRotation(link, anchor: Vec3Like): void
  moveSection(link, offset: Vec3Like, duration): void

  incrementBlockBreakingProgress(pos: BlockPosLike): void

  setBlocks(selection, state, spawnParticles): void
  destroyBlock(pos: BlockPosLike): void
  setBlock(pos, state, spawnParticles): void
  replaceBlocks(selection, state, spawnParticles): void
  modifyBlock(pos, fn, spawnParticles): void
  cycleBlockProperty(pos, property: string): void
  modifyBlocks(selection, fn, spawnParticles): void
  toggleRedstonePower(selection): void

  createItemEntity(location: Vec3Like, motion: Vec3Like, item: string): EntityLink
  modifyEntity(link: EntityLink, fn: (entity: ItemEntityHandle) => void): void
  modifyBlockEntityNBT(selection, blockEntityType, fn, reDrawBlocks?): void
}
```

### Sections

- `showSection`: creates a temporary section and, when the fade completes, merges it into the
  base section. Use for the initial reveal and for blocks that should become part of the scene.
- `showIndependentSection`: creates a section that stays separate. Returns a link used by
  move/rotate/hide/merge APIs.
- `showIndependentSectionImmediately`: same, with no fade; the link is resolvable right away.
- `showSectionAndMerge`: reveals a region into an existing independent section.
- `glueBlockOnto`: reveals one block into an existing section.
- `hideSection`: removes a selection from the base section with a fade.
- `hideIndependentSection`: fades out and deletes an independent section.
- `makeSectionIndependent`: removes a selection from the base and returns it as a separate,
  visible section. Use before moving/rotating a part of the build.
- `restoreBlocks`: restores the original structure blocks in a selection.
- Fade direction is the direction blocks travel as they fade in (for example `"down"` means
  they start above and settle down). For hiding, it is the direction they leave toward.

### Transforms

- `moveSection(link, offset, ticks)`: animates by `offset`. `ticks = 0` snaps.
- `rotateSection(link, x, y, z, ticks)`: animates rotation in degrees. The pivot is the
  section's current center unless configured.
- `configureCenterOfRotation(link, anchor)`: sets the pivot in world coordinates. Call before
  rotating.

### Blocks

- `setBlocks`: writes every position in the selection, including air.
- `replaceBlocks`: writes only positions that are not air.
- `setBlock`: one position.
- `destroyBlock`: sets air and spawns the break effect.
- `modifyBlock`: reads the current state, calls `fn`, writes the result. The result is parsed
  when the instruction ticks.
- `modifyBlocks`: same over a selection.
- `cycleBlockProperty`: advances a property to its next allowed value.
- `toggleRedstonePower`: sets `power` to `"15"` when `"0"`, otherwise `"0"`, and flips
  `powered`/`lit`. Use for demonstrations, not exact signal math.
- `incrementBlockBreakingProgress`: each call advances one destroy stage. Starting from none,
  the first call shows stage 0, the 8th leaves stage 7, and the 9th destroys the block. Pair
  with `idle(2–4)` between calls for a visible crack animation.

### Items

```ts
const drop = scene
  .world()
  .createItemEntity(util.vector().centerOf(3, 2, 3), util.vector().of(0, 0.2, 0), "minecraft:redstone")
scene.idle(10)
scene.world().modifyEntity(drop, (entity) => {
  entity.setMotion([0, -0.1, 0])
})
```

`ItemEntityHandle` exposes live `position`, `motion`, `item`, `setPosition`, `setMotion`,
`setItem`, `discard`. Items fall with gravity and spin; they are the only entity type.

### Block entities

`modifyBlockEntityNBT(selection, blockEntityType, fn, reDrawBlocks?)` calls `fn` only for
positions whose block-entity NBT id matches `blockEntityType` (namespace defaults to
`minecraft:`). Example: `"minecraft:chest"`, `"minecraft:sign"`. Sign text is not drawn by the
renderer; chests, signs, beds, banners, skulls, shulker boxes and similar are drawn as models.

## 7. OverlayInstructions

```ts
interface OverlayInstructions {
  showText(duration: number): TextElementBuilder
  showOutlineWithText(selection: Selection, duration: number): TextElementBuilder
  showControls(sceneSpace: Vec3Like, direction: Pointing, duration: number): InputElementBuilder
  chaseBoundingBoxOutline(color, slot, boundingBox: AABB, duration): void
  showLine(color, start, end, duration): void
  showBigLine(color, start, end, duration): void
  showOutline(color, slot, selection, duration): void
}
```

`TextElementBuilder`:

```ts
scene.overlay()
  .showOutlineWithText(util.select().position(2, 1, 2), 60)
  .colored("blue")
  .text({ en: "Input", zh: "输入" })
  .pointAt(util.vector().topOf(2, 1, 2))
  .placeNearTarget()
  .independent(0)
  .attachKeyFrame()
```

- `text(text, ...params)`: string or `{ en, zh }`. `params` fill `%s` (sequential) and `%N$s`
  (positional).
- `colored(palette)`: text and, for `showOutlineWithText`, its outline.
- `pointAt(vec)`: draws a connector to that world point. Without it, the box is centered near
  the top.
- `placeNearTarget()`: keeps the box on the near side of the point. Use near screen edges.
- `independent(y)`: forces the box to the top area with an extra y offset in GUI pixels.
- `attachKeyFrame()`: adds a keyframe 6 ticks after the current time.

`InputElementBuilder`:

```ts
scene.overlay()
  .showControls(util.vector().topOf(2, 1, 2), "down", 40)
  .rightClick()
  .whileSneaking()
  .withItem("minecraft:redstone")
```

- `pointing`: `"up" | "down" | "left" | "right"` — the direction the callout points from the
  control box toward the subject.
- `.leftClick()`, `.rightClick()`, `.scroll()`
- `.whileSneaking()`, `.whileCTRL()`
- `.withItem(id)` shows an item icon.

`duration` is the readable lifetime in ticks. The window lives for `duration + 10` ticks: a
5-tick fade-in, `duration` readable ticks, and a 5-tick fade-out. One text/control
at a time is easier to read.

Outlines:

- `showOutline(color, slot, selection, duration)`: outline a selection. `slot` is an identity
  key; reuse a slot to refresh an existing outline (for example a chasing box).
- `chaseBoundingBoxOutline(color, slot, aabb, duration)`: a smoothly chasing box around a
  moving object. Refresh with the same slot each beat.
- `showLine` / `showBigLine`: a line between two points; big is twice as wide.

## 8. EffectInstructions

```ts
interface EffectInstructions {
  emitParticles(location, emitter, amountPerCycle: number, cycles: number): void
  simpleParticleEmitter(particle: ParticleOptions, motion: Vec3Like): ParticleEmitter
  particleEmitterWithinBlockSpace(particle: ParticleOptions, motion: Vec3Like): ParticleEmitter
  indicateRedstone(pos: BlockPosLike): void
  indicateSuccess(pos: BlockPosLike): void
  createRedstoneParticles(pos: BlockPosLike, color: number, amount: number): void
}
```

Particles: `"flame"`, `"smoke"`, `"lava"`, `"bubble"`, `"happy_villager"`, `"note"`,
`"poof"`, `{ type: "dust", color: 0xff0000, scale: 1 }`, `{ type: "block", state }`.

```ts
scene.effects().emitParticles(
  util.vector().centerOf(2, 1, 2),
  scene.effects().simpleParticleEmitter({ type: "dust", color: 0xff5d6c }, util.vector().of(0, 0.1, 0)),
  2,
  20,
)
```

- `emitParticles`: `amountPerCycle` particles per tick for `cycles` ticks. Fractional amounts
  accumulate.
- `particleEmitterWithinBlockSpace`: positions the emitter inside the block instead of at its
  center.
- `indicateRedstone`: red dust at a position. `indicateSuccess`: green-white success puff.
- Use one burst per consequence. The particle budget is 2048 live particles.

## 9. SpecialInstructions and DebugInstructions

```ts
const link = scene.world().showIndependentSection(selection, "down")
scene.special().hideElement(link, "up")       // fade out any linked element

scene.debug().enqueueCallback((scene) => {
  const state = scene.getBlockState([2, 1, 2])
  if (state) scene.setBlock([2, 1, 2], state.with("lit", true))
})
```

`enqueueCallback` is a one-shot tick-time callback. Prefer the typed builder methods; use it only
for logic the builder cannot express.

## 10. Palette

```ts
PONDER_PALETTE = {
  white: 0xeeeeee,
  black: 0x221111,
  red: 0xff5d6c,
  green: 0x8cba51,
  blue: 0x5f6caf,
  slow: 0x22ff22,
  medium: 0x0084ff,
  fast: 0xff55ff,
  input: 0x7fcde0,
  output: 0xddc166,
}
```

Text uses a 50% mix with warm off-white (`paletteTextColor`). Keep semantic meaning stable
across scenes: red input/danger, green success/output, blue information, cyan/amber ports.

## 11. Host runtime API

These are the pieces a host uses; authors rarely call them directly.

```ts
readStructure(bytes: Uint8Array, registry): StructureTemplate
createPonderResources(json: PonderResourcesJson): PonderResources
createScene(storyBoard, template, resources, id?): PonderScene
validateStoryBoard(storyBoard, nbtBytes, resources): { errors, warnings }
buildSectionMesh(level, selection, resources): SectionMesh
buildItemMesh(itemId, resources, display): QuadBuffer
computeCamera(scene, width, height, pt): SceneCamera
computeOverlay(scene, camera, viewport, pt, locale): OverlaySnapshot
collectTranscript(scene, locale): { title, steps }
```

A player loop:

1. `scene.begin()`.
2. Per frame: accumulate `dt / 50` (ticks per ms); while ≥ 1, `scene.tick()`.
3. Render with `pt` as the fractional tick for interpolation.
4. `scene.seekToTime(t)` for seeking; it is deterministic.
5. Stop when `scene.finished` and `scene.currentTime >= scene.totalTime`.
6. `collectTranscript(scene, locale)` for clients without a GPU; it begins, ticks and begins
   again.

A renderer iterates `scene.elements`, keeps elements with `kind === "section"`, `visible`, and
`fade.get(pt) >= 1/1024`, and rebuilds a section's mesh when `meshVersion` changes. See
`references/integration.md` for the full contract, including translucency and particles.

## 12. Limits

- Vanilla blocks and the special-rendered block entities only.
- Item entities only; no mobs, carts or custom entities.
- Signs draw their board, not their text.
- No audio and no GUI screenshots.
- Particle capacity 2048; extra spawns are dropped.
- Selections outside the structure bounds do nothing.
- One scene should carry one idea; split long lessons into multiple storyboards.
