# Host integration contract

`@gtmc/ponder` is the scene runtime, not a complete site. A host supplies three things:
baked block assets, a way to discover scene modules, and a player. This reference describes the
contract so the skill works in any project.

## 1. Package layout

```text
@gtmc/ponder            browser- and Node-safe runtime, no DOM/fetch/React
@gtmc/ponder/bake       Node-only asset baking (sharp, fflate)
@gtmc/ponder/authoring  Node-only type stripping and validation (node:module)
```

The root entry exports `createScene`, `readStructure`, `createPonderResources`,
`buildSectionMesh`, `buildItemMesh`, `computeCamera`, `computeOverlay`, `collectTranscript`,
the scene/element/instruction types and `normalizeStoryBoards`. The Node-only authoring entry
exports `compileSceneModule`, `validateStoryBoard` and `PONDER_SCENE_FILE_RE`.

Never import `bake`, `authoring` or `node:*` into a browser bundle.

## 2. Discovery and registration

The host decides how a storyboard reaches a page. Common mechanisms:

- a Markdown/directive node that points at a scene file;
- a content manifest entry with a scene path;
- a registry keyed by an id;
- a route that imports a known scene module.

Whatever it is, the host must know:

1. **The scene module URL** (compiled JS in the browser).
2. **The structure URL** (the `.nbt` named by the storyboard's `schematic`, resolved relative to
   the module).
3. **The resources URL** (baked `resources.json` and `atlas.png`).

Keep these conventions in one place. Do not make authors write absolute URLs; accept a
repository-relative path and normalize it once.

## 3. Build pipeline

A robust build has four stages.

### Bake resources (once per resource pack)

```ts
import { bakePonderResources } from "@gtmc/ponder/bake"

const { atlasPng, resources } = await bakePonderResources({ packZip, blockData })
```

- `packZip` is the vanilla resource pack ZIP.
- `blockData` is the mcmeta block summary JSON for the same Minecraft version.
- Write `atlas.png`, `resources.json` and serve them together.
- This step is deterministic; cache it unless the pack or pack version changes.

### Discover scene references

Collect every referenced scene path from the host's content. The runtime's
`PONDER_SCENE_FILE_RE` (from `@gtmc/ponder/authoring`) matches `.ponder.ts` / `.ponder.js`; the
host may allow another naming convention, but keep one.

### Compile and validate each scene module

```ts
import { compileSceneModule, validateStoryBoard } from "@gtmc/ponder/authoring"
import { createPonderResources, readStructure } from "@gtmc/ponder"

const compiled = compileSceneModule(source, fileName) // strips types, rejects runtime imports
const module = await import(writtenCompiledUrl)
const boards = normalizeStoryBoards(module.default)
const resources = createPonderResources(resourcesJson)

for (const board of boards) {
  const template = readStructure(nbtBytes, resources)
  const { errors, warnings } = validateStoryBoard(board, nbtBytes, resources)
}
```

Fail the build on `errors`; log `warnings` (unknown blocks render empty, ignored entities,
missing title). Mirror the compiled module and its `.nbt` into the served asset directory.

**Important:** the compiled `.js` is ESM. If the served directory is not inside a package with
`"type": "module"`, write a `package.json` with `{"type":"module"}` there, or import through a
data URL. Without this, a Node build treats the file as CommonJS and fails on `export default`.

### Produce a transcript for no-GPU clients

The host can precompute `collectTranscript(scene, locale)` at build time and ship the steps as
data, or compute it in the browser after loading the scene. Either way, the transcript is the
accessibility and fallback story: title + ordered text beats.

## 4. Browser runtime

```ts
const resourcesJson = await fetch(resourcesUrl).then((r) => r.json())
const atlas = await createImageBitmap(await fetch(atlasUrl).then((r) => r.blob()))
const resources = createPonderResources(resourcesJson)

const module = await import(sceneUrl)
const boards = normalizeStoryBoards(module.default)

const template = readStructure(new Uint8Array(await fetch(nbtUrl).then((r) => r.arrayBuffer())), resources)
const scene = createScene(boards[0], template, resources, sceneId)
scene.begin()
```

### The 20 tps loop

```ts
let last = performance.now()
let accumulator = 0
let playing = true

function frame(now: number) {
  const dt = Math.min(now - last, 250)
  last = now
  if (playing) {
    accumulator += dt / 50 // 50 ms per tick
    while (accumulator >= 1) {
      scene.tick()
      accumulator -= 1
    }
    if (scene.finished && scene.currentTime >= scene.totalTime) playing = false
  }
  const pt = accumulator
  render(scene, pt)
  requestAnimationFrame(frame)
}
```

- Clamp `dt` to avoid huge catch-up loops after a tab is backgrounded.
- `pt` is the fractional tick used for interpolation (`LerpedFloat.get(pt)`, camera, section
  matrices).
- `scene.seekToTime(t)` is deterministic: it begins, ticks `t` times, and suppresses particles.
  Use it for sliders and replays.
- `scene.begin()` resets the level, sections, particles, keyframes and RNG. Call it before
  replaying or switching scenes.
- `scene.finished` is true when the schedule is empty; `markAsFinished` ends it earlier.

### Multiple storyboards

`createScene` one scene per storyboard. Keep them in an array with their own templates and
switch by index; call `begin()` when entering a scene. Do not reuse a scene object across
storyboards.

## 5. Renderer contract

The runtime gives a CPU mesh and a camera; the host decides how to draw.

### Sections

```ts
for (const element of scene.elements) {
  if (element.kind !== "section") continue
  if (!element.visible || element.fade.get(pt) < 1 / 1024) continue
  if (cache.get(element).version !== element.meshVersion) {
    const mesh = buildSectionMesh(scene.level, element.selection, resources)
    cache.set(element, { version: element.meshVersion, mesh })
  }
  draw(mesh, element.modelMatrix(pt), element.brightness(pt))
}
```

- Rebuild only when `meshVersion` changes.
- `modelMatrix(pt)` includes offsets, rotation and fade translation.
- `brightness(pt)` is the fade-driven light curve. Multiply it into the block color.
- `SectionMesh` has `opaque` and `translucent` quad buffers. Draw opaque first, then
  translucent sorted back to front.
- `mesh.warnings` lists blocks that failed to mesh; surface them in development.

### Vertex layout

```ts
VERTEX_STRIDE_FLOATS = 15
// float32x3 position @ 0, float32x2 uv @ 12, float32x4 uv_limit @ 20,
// float32x3 color @ 36, float32x3 normal @ 48
```

`QuadBuffer.centers` stores 3 floats per quad for translucency sorting. Vertex color is tint
RGB, not alpha.

### Camera and overlay

```ts
const camera = computeCamera(scene, cssWidth, cssHeight, pt)
const overlay = computeOverlay(scene, camera, { width, height }, pt, locale)
```

- `camera.viewProj` is column-major, WebGPU clip space; `camera.screen` maps scene to CSS px.
- `camera.camRight`, `camUp`, `viewDir` are world-space unit vectors for billboards and sorting.
- `overlay.texts` and `overlay.inputs` are CSS-pixel placements; the host positions DOM.
- The host may choose another projection, but then it must also place text windows itself.

### Items, particles, outlines

- Item entities: `buildItemMesh(itemId, resources, "ground")`, model from the element's
  `renderTransform(pt)` (or the documented bob/spin formula).
- Particles: `scene.particles.particles` with `{pos, prevPos, size, color, sprite, age,
  lifetime}`. Sprites are atlas ids or a sub-rect for block crumbs.
- Outlines: `scene.outliner.segments()` returns line segments with color, alpha and width in
  blocks. Convert width to pixels with `camera.pixelsPerBlock`.

### Platform

- The base plate is visual only; the host may draw it with the shadow shader or skip it.
- `scene.basePlate` holds `{ offsetX, offsetZ, size }`; `scene.hidePlatformShadow` disables the
  shadow.
- `scene.scaleFactor`, `scene.yOffset` and `scene.xRotation`/`yRotation` are part of the camera.

## 6. No-GPU fallback

`typeof navigator.gpu === "undefined"` or a failed `navigator.gpu.requestAdapter()` must not be
an error state. Show:

1. A short notice ("This browser cannot display the animated scene.").
2. the scene title;
3. an ordered list of `collectTranscript(scene, locale).steps`.

The transcript ticks the scene synchronously; for a 10-second scene it is cheap. Cache it per
scene and locale.

## 7. Determinism

The runtime seeds its RNG to 1 in `begin()` and resets particle state. A scene must produce the
same frames when:

- played from the start;
- seeked to time `t`;
- replayed after finishing.

Things that break determinism:

- mutating captured objects in the storyboard after construction;
- reading `Math.random()` or the clock;
- relying on module-level mutable state;
- scheduling work with `setTimeout` instead of scene ticks.

Use `addInstruction`, `modify*`, or `debug().enqueueCallback` for tick-time logic.

## 8. Performance

- Mesh per section, not per block. Keep the number of independent sections small (one per
  moving part, plus the base).
- Reuse geometry slots; rebuild only on `meshVersion` changes.
- Merge sections when a part stops moving and becomes part of the build
  (`showSectionAndMerge` or `mergeOnto` semantics).
- Cap particles at 2048. Emit bursts, not continuous fountains.
- Cache item meshes per item id.
- Avoid huge selections (`everywhere()` on a large structure) unless the scene is a reveal.

## 9. Trust

Scene modules are code. The authoring compiler rejects imports, but the code still runs in the
build and in readers' browsers. Treat scene files with the same trust as the host's article or
content source. If the host accepts untrusted content, run validation in a sandbox and do not
execute unknown modules in the browser without review.

## 10. Minimal host checklist

- [ ] `@gtmc/ponder` is a dependency.
- [ ] A resource bake step produces `resources.json` + `atlas.png`.
- [ ] Scene modules are discovered by one documented convention.
- [ ] Build compiles, mirrors the `.nbt`, and fails on `validateStoryBoard` errors.
- [ ] Browser loads resources, structure and module, then calls `createScene`.
- [ ] The player loop ticks at 20 tps, clamps dt, and supports seek.
- [ ] Sections rebuild on `meshVersion`; opaque before translucent.
- [ ] Overlay text is DOM or canvas text placed from `computeOverlay`.
- [ ] No-GPU clients get the notice + transcript.
- [ ] Scenes are deterministic across replay and seek.
