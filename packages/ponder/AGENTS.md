# AGENTS.md

`@gtmc/ponder` is a TypeScript port of Create's [Ponder](https://github.com/Creators-of-Create/Ponder) scene system. It plays deterministic, scripted block scenes (structure reveal, block edits, redstone toggles, item drops, text windows, camera moves) in a browser, without Minecraft.

## Non-negotiable: API fidelity

**This package transliterates the original Ponder API; it is not a redesign of it.**

- The upstream Java source is the reference for names, signatures, parameter order, units, tick semantics and visual behavior. Port them as-is.
- A **subset** is allowed: if a Java API cannot be ported or is not needed, leave it out. Do not replace it with a differently shaped TypeScript API that covers the same ground.
- **Divergence is not allowed.** Do not rename methods for TypeScript taste, merge methods, change tick/degree/block units, reorder effects, or alter when an instruction becomes visible. A scene written against Ponder's documented behavior must behave the same here.
- If a feature, helper or abstraction is genuinely needed beyond upstream, it MUST be a new layer built on the existing public API (another export, another package, or a consumer-side helper). Never change the transliterated interfaces in `src/api.ts` to accommodate it.

Treat `src/api.ts` as the compatibility surface. Changes there are API changes.

## Stack

- TypeScript strict mode, ESM only; no DOM, React, `next`, or framework code.
- `deepslate` for Minecraft block states, NBT, block models and rendering primitives.
- `gl-matrix` for camera transforms; `sharp` + `fflate` only in the Node-only bake entry.
- Tests run with Vitest through Vite+ (`vp test`).

## Entry points

| Entry | Runtime | Contents |
|---|---|---|
| `@gtmc/ponder` (`src/index.ts`) | browser + Node | Scene runtime, geometry, camera, overlay, transcript |
| `@gtmc/ponder/bake` (`src/bake/index.ts`) | Node only | `bakePonderResources`: resource pack + block data → atlas PNG + resource JSON |
| `@gtmc/ponder/authoring` (`src/authoring/index.ts`) | Node only | `compileSceneModule`, `validateStoryBoard`, `PONDER_SCENE_FILE_RE` |

The root entry must never import `node:*`, `sharp`, or `fflate`. The Node-only entries must never be pulled into a browser bundle.

## Architecture

```text
.ponder.ts storyboard (schematic + program)
        │  createScene()
        ▼
PonderScene ── schedule of PonderInstructions (ticks in scene order)
        │            └── SceneBuilder: overlay / world / effects / special / debug
        ├── PonderLevel (mutable copy of StructureTemplate; immutable block states)
        ├── elements (sections, text, input, item entities) + outliner + particles
        └── camera / overlay / mesh read this state; the host renders it
```

- `src/api.ts` — Java-mirrored interfaces: `SceneBuilder`, `WorldInstructions`, `OverlayInstructions`, `EffectInstructions`, `PonderStoryBoard`, links, enums.
- `src/scene/` — `PonderScene` owns level, schedule, elements, keyframes and camera rotation. `begin()` rewinds; `tick()` advances one tick (elements first, then the schedule, stopping at a blocking instruction). `TickingInstruction` extends `totalTime` only when blocking. `builder.ts` implements the public surfaces by scheduling instructions; `instructions/` holds one class per Java instruction; `elements/` holds animated scene elements.
- `src/world/` — `PonderLevel` (mutable structure workspace, cloned block-entity NBT), `Selection` (immutable `BlockPos` set), `PonderBlockState` (immutable state with defaults).
- `src/nbt/structure.ts` — vanilla structure NBT reader; unknown/modded blocks are reported, not fatal. `src/mesh.ts` — section/item meshing into `QuadBuffer`s for WebGPU. `src/scene/camera.ts` and `overlay.ts` produce viewport-space transforms/placements. `src/assets/resources.ts` — baked resource lookup shared by meshing and the bake entry.
- `src/scene/util.ts` — `SceneBuildingUtil` exposes constructors (`select`, `vector`, `grid`, `block`, `aabb`) because scene modules cannot import modules. `src/i18n.ts` — `{ en, zh }` text and Java-style `%s` substitution. `src/errors.ts` — `PonderError` for author defects.

## Scene modules

A scene file default-exports a `PonderStoryBoard` or an array. `compileSceneModule` strips types and rejects runtime `import` / `require`; only `import type` is allowed. Keep scene modules standalone and add any helper they need to `SceneBuildingUtil`, not as an import.

Scenes are deterministic: RNG is reseeded in `begin()`, so replays and `seekToTime()` must produce identical frames. Do not read clocks or `Math.random()` from runtime code.

## Consumers

`apps/web` owns the browser player/renderer, resource baking and build-time scene validation; `packages/microtiming` generates scenes programmatically. Both consume only the public exports above. Keep host concerns (fetch, WebGPU, Next, file IO) in those packages.

## Commands

From `packages/ponder`:

```bash
vp test run <file>     # one Vitest file
vp test run            # this package's suite
pnpm typecheck         # tsc --noEmit
```

From the repository root, `pnpm check` (format + lint + typecheck) and `pnpm test` (all packages) are the gates before declaring a change complete.

## Conventions

- Follow the existing `PonderError` style: messages name the offending value, since authors read them during content builds.
- Keep `Vec3`, `BlockPos`, `PonderBlockState` and `Selection` immutable; return new instances.
- Match upstream tick constants (20 tps, 15-tick fades) instead of inventing new timing.
- No `as any`, `@ts-ignore`, or `@ts-expect-error`; fix the types.
- Add an instruction test only for behavior with real scheduling/state logic; fixtures live in `test/fixtures/` (`mini-resources.json` and upstream's `scene_1.nbt`).
