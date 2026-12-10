---
name: ponder-web
description: Create, modify, review and debug animated Minecraft block scenes with Ponder Web (@gtmc/ponder) — storyboard scripts that reveal builds, highlight parts, change blocks, show redstone and drop items. Use when the user mentions Ponder, .ponder.ts scenes, scene storyboards, a scene viewer, or asks for a block teaching animation, block reveal, redstone demo, or scripted scene playback.
---

# Directing Ponder Web scenes

Ponder Web (`@gtmc/ponder`) is a TypeScript port of Create's Ponder scene system. A scene is a
**storyboard**: a short, deterministic, scripted animation over a Minecraft structure, narrated
with text windows and highlights. It is not a general video editor and it has no sound.

The scene you write is data + timing. The host app supplies the structure, the baked block
assets, the renderer and the player. Your job is to make the **teaching moment** land: what the
viewer should notice, in what order, and why it changes.

Unless the host project says otherwise, a scene is one `.ponder.ts` (or `.ponder.js`) file that
default-exports a `PonderStoryBoard` or an array of them, plus the `.nbt` structure it names.

## Three rules before anything else

### 1. Plan the lesson before the animation

Write the beat sheet first, in plain language:

- **Who is watching** and what do they already know?
- **The one thing** they must remember when the scene ends.
- **The causal chain** that proves it: initial state → action → visible consequence.
- **What is on screen**: structure size, the parts that matter, the camera side that shows them.
- **What is not on screen**: everything you will hide, skip or leave unsaid.

If you cannot state the lesson in one sentence, the scene is not ready to animate. Do not open
the editor and start adding `idle()` calls.

### 2. No slop

Slop is a scene made of defaults: every section fades in at once, three text boxes overlap, the
camera spins for no reason, particles fire on every block change, and the text says "This is a
block". A viewer recognizes it immediately and learns nothing.

Do not ship:

- The same entrance for every object; reveal in causal order instead.
- A camera rotation with no new information to show.
- Text that repeats what the viewer can already see.
- More than one highlighted subject at a time.
- Outlines on the whole build, or on every block of a region.
- Every effect on every change. One consequence per action.
- A scene that starts before the viewer can see the subject, or ends while a text is still
  being read.
- Placeholder names, invented numbers, or copy lifted from another scene.

### 3. The scene file is the source of truth

Keep the choreography in the storyboard. Do not generate it with a script, do not compute it
from external data at render time, and do not hand-edit the compiled output. Change the scene
file, re-run the host's validation, and preview again.

Scene modules are stripped of types and run in the host's build and in readers' browsers:

- `import type ...` is allowed. **Runtime imports, `require` and `export ... from` are not.**
- Keep the module standalone. Do not import helper modules, JSON or assets.
- The only external input is the structure named by `schematic` (relative to the scene file).
- Vanilla blocks only. Mod blocks parse as unknown and render empty.

## 1. Find the host integration

The package is renderer- and framework-agnostic, so the host decides how scenes are registered
and played. Before writing, spend a minute finding its conventions:

1. Confirm `@gtmc/ponder` is a dependency (`package.json`, lockfile, or workspace).
2. Find existing `*.ponder.ts` files. Copy their location, naming, `schematic` style and
   localization style. Do not invent a second convention.
3. Find how a scene reaches a page: a Markdown/directive handler, a registry, a route, a CMS
   field, or an explicit viewer component. Use the host's mechanism.
4. Find how scenes are validated and previewed. Look for `validateStoryBoard`,
   `generate*Assets`, a build script, or a dev page. Record the exact command.

If the host has no player yet, see `references/integration.md` for the runtime contract. You can
still validate a storyboard headlessly with `readStructure`, `createScene` and
`validateStoryBoard`, without rendering anything.

Do not hardcode paths, ports, slugs or build commands from another project. The host project
owns those.

## 2. Define the scene contract

```ts
import type { PonderStoryBoard } from "@gtmc/ponder";

export default {
  schematic: "./machine.nbt", // relative to this file, must end in .nbt
  component: "minecraft:observer", // optional item icon in the viewer header
  program(scene, util) {
    // choreography
  },
} satisfies PonderStoryBoard;
```

- Prefer `satisfies PonderStoryBoard`. It types `scene`/`util` without widening the object.
- A module may export an **array** of storyboards; the host shows them as scenes in order.
- `title(sceneId, text)` is required in practice. The first argument is a stable id; the second
  is a string or `{ en, zh }`. Keep titles short.
- `schematic` paths are relative and must not escape the scene directory. Keep the `.nbt` next
  to the scene file unless the host documents a shared structure directory.
- Use lowercase namespaced item ids for `component` and item APIs (`minecraft:redstone_lamp`).

## 3. Write the beat sheet, then the ticks

Ponder runs at **20 ticks per second**. Everything is authored in ticks.

| Real time | Ticks   | Typical use                            |
| --------- | ------- | -------------------------------------- |
| 0.1 s     | 2       | a flick, a particle burst              |
| 0.25 s    | 5       | a quick block change                   |
| 0.5 s     | 10      | an entrance or a small move            |
| 0.75 s    | 15      | default section fade                   |
| 1 s       | 20      | a readable beat                        |
| 2 s       | 40      | read a short text, watch a consequence |
| 3 s       | 60      | default text window, a deliberate hold |
| 4–6 s     | 80–120  | a full teaching scene                  |
| 8–10 s    | 160–200 | the upper bound for one idea           |

Write a table like this before coding:

| Beat        | Ticks   | On screen                    | Text / cue           |
| ----------- | ------- | ---------------------------- | -------------------- |
| Establish   | 0–20    | plate + structure fades down | title                |
| Focus       | 20–50   | outline the input            | "Power enters here"  |
| Action      | 50–70   | lever flips, wire tints      | right-click hint     |
| Consequence | 70–110  | lamp lights, dust            | "The lamp lights up" |
| Settle      | 110–140 | camera turns to the output   | keyframe             |

Then translate each row into blocking `idle()` calls and non-blocking actions. If a row has no
observable change, cut it.

### Blocking vs non-blocking

Only `idle`, `idleSeconds`, `markAsFinished` (at its tick) and other `TickingInstruction`s with
`blocking: true` extend `totalTime`. Text, outlines, section reveals, block changes, particles,
item entities and keyframes are **non-blocking**: they start when the schedule reaches them and
run alongside the idles that follow.

Consequences:

- Several non-blocking instructions in a row run on the same tick; separate them with `idle()`
  when they should read as separate beats.
- A `showText(60)` needs roughly `idle(60)` after it, or later beats will play over it.
- A section fade of 15 ticks overlaps the next `idle`; that is usually what you want.
- `markAsFinished()` ends the scene when the schedule reaches it. Put it after the final hold,
  otherwise the scene ends as soon as the last action is scheduled.
- Without `markAsFinished`, the scene still finishes when the schedule empties; `totalTime` may
  be shorter than the last non-blocking action. Do not rely on that.

## 4. Compose with the scene vocabulary

A reliable teaching scene uses five moves, in this order. Skip a move only when the structure
makes it meaningless.

### Establish

```ts
scene.title("gearbox_intro", { en: "Gearbox", zh: "齿轮箱" });
scene.configureBasePlate(0, 0, 7); // only for non-square or offset builds
scene.showBasePlate();
scene.idle(10);
scene.world().showSection(util.select().layersFrom(1), "down");
scene.idle(20);
```

- `showBasePlate()` starts the platform reveal (a 15-tick fade); the build fades in separately.
- `"down"` means the blocks travel downward into place (they start above). Pick the direction
  that reads as "dropping into the world" from the camera's view.
- Reveal the **whole subject** once. Do not reveal it again piece by piece unless assembly is
  the lesson.

### Focus

```ts
scene
  .overlay()
  .showOutlineWithText(util.select().position(3, 1, 2), 50)
  .colored("blue")
  .text({ en: "Input shaft", zh: "输入轴" })
  .pointAt(util.vector().topOf(3, 1, 2))
  .placeNearTarget()
  .attachKeyFrame();
scene.idle(50);
```

- One outline + one text is the strongest focus. Use `showOutline` alone when the text would
  cover the subject.
- `pointAt` places the connector; `placeNearTarget()` keeps the box on the subject's side.
- `attachKeyFrame()` makes the beat seekable. Add keyframes at focus and consequence beats.
- Use `showControls(...)` when the viewer must perform an action. Pair it with
  `.rightClick()`, `.leftClick()` or `.scroll()` and, when relevant, `.whileSneaking()`.

### Action

```ts
scene
  .world()
  .setBlock(
    [3, 1, 2],
    "minecraft:lever[face=floor,facing=east,powered=false]",
    false,
  );
scene.idle(10);
scene.world().toggleRedstonePower(util.select().fromTo(2, 1, 2, 5, 1, 2));
scene.effects().indicateRedstone([3, 1, 2]);
scene.idle(20);
```

- Parse block strings at build time: a bad property throws while the scene is validated.
- `setBlocks` replaces air too; `replaceBlocks` skips air; `setBlock` changes one position.
- `spawnParticles: true` spawns the block-break effect. Use it for destruction, not for every
  state change.
- `toggleRedstonePower` flips power 0↔15 and `powered`/`lit`. Use it for demonstrations where
  the exact signal strength does not matter. For exact values, use `modifyBlock`/`setBlock`.
- `cycleBlockProperty` is good for "and the next state is…" beats; it cycles allowed values.

### Consequence

```ts
scene
  .overlay()
  .showOutlineWithText(util.select().position(6, 1, 2), 60)
  .colored("green")
  .text({ en: "The lamp lights up", zh: "红石灯被点亮" })
  .placeNearTarget();
scene.effects().indicateSuccess([6, 1, 2]);
scene.idle(60);
```

- Show the **result** on the object that changed, not on the whole build.
- Green means success/output, red means input/danger/redstone, blue means information,
  `input`/`output` are for ports. Do not recolor for decoration.
- One consequence effect is enough: dust, a particle puff, or a sound-like visual. Never all.

### Settle

```ts
scene.rotateCameraY(90); // only if the new side reveals something
scene.idle(40);
scene.markAsFinished();
```

- Hold after the last change so the viewer can read the final state.
- Camera moves are slow by design. Rotate when the new angle shows the **other end** of the
  causal chain; skip it when the camera already shows everything.
- Finish on a stable frame, not mid-fade.

## 5. Text, color and readability

- Text is a caption, not a paragraph: **2–6 words**, one clause.
- State the teaching point, not the object name. "Power enters here" beats "Lever".
- Every text window should be visible for at least 35–40 ticks. `showText(60)` + `idle(60)` is a
  safe default.
- Prefer one text at a time. If two ideas must coexist, put them at different ends of the build
  with different colors.
- `colored()` also recolors the outline from `showOutlineWithText`, so text and highlight agree.
- Use `placeNearTarget()` for anything near the screen edge, and `independent(y)` only when the
  default layout collides with the subject.
- Localize with `{ en, zh }` when the host supports both. Do not leave one language missing.
- Palette: `white` neutral, `red` input/error, `green` success/output, `blue` information,
  `slow`/`medium`/`fast` for speeds, `input`/`output` for ports.

## 6. Animation grammar

Use the runtime's motion instead of faking it with many small block changes.

| Intent                   | Move                                                  | Notes                                    |
| ------------------------ | ----------------------------------------------------- | ---------------------------------------- |
| Reveal a region          | `showSection(selection, direction)`                   | 15-tick fade; merges into the base       |
| Reveal and keep separate | `showIndependentSection(selection, direction)`        | returns a `SectionLink`                  |
| Add onto a kept section  | `showSectionAndMerge(selection, direction, link)`     | reveal a sub-part into an existing group |
| Focus                    | outline / outline + text                              | one subject at a time                    |
| Move a group             | `moveSection(link, offset, ticks)`                    | use 8–15 ticks; 0 for a snap             |
| Rotate a group           | `configureCenterOfRotation` then `rotateSection(...)` | set the pivot first                      |
| Remove a group           | `hideIndependentSection(link, direction)`             | fade out, then delete                    |
| Change a block           | `setBlock` / `setBlocks` / `modifyBlock`              | no particle unless it breaks             |
| Break a block            | `destroyBlock`                                        | spawns crumbs                            |
| Drop an item             | `createItemEntity(center, motion, item)`              | gravity + spin included                  |
| Emphasize a signal       | `indicateRedstone` / `indicateSuccess`                | one burst                                |
| Camera                   | `rotateCameraY(degrees)`                              | slow; pair with a hold                   |

Do not animate a section and immediately hide it in the same beat. Give each move one readable
hold. Stagger related reveals by 2–4 ticks only when they are genuinely separate objects.

## 7. Review loop

1. **Validate headlessly.** Run the host's validation command, or call `validateStoryBoard`
   with the scene source and its `.nbt`. Fix every error; treat warnings as review notes
   (unknown blocks render empty, ignored entities, missing title).
2. **Preview at real time.** Open the host's viewer/dev page. Watch it once without pausing.
   Then seek to each keyframe and inspect the frame.
3. **Check the frames, not the intent.** Can you read each text in its window? Is the focused
   block visible, not covered? Does the consequence read without the caption? Is the final
   frame stable?
4. **Check seeking.** Drag the slider to the middle and replay. The scene must be deterministic:
   same blocks, same sections, same particles. If not, you are reading mutable state in the
   storyboard; move it into `addInstruction` or a `modify*` callback.
5. **Check the fallback.** If the host has a transcript for no-WebGPU clients, read it as a
   story. If the steps do not make sense without the picture, the scene's text beats are too
   thin.
6. **Re-run validation after every edit.** A scene that only fails in the browser is usually an
   unvalidated one.

There is no universal CLI. Use the host's commands; if none exist, a small script that imports
`readStructure`, `createScene`, `validateStoryBoard` and `buildSectionMesh` from `@gtmc/ponder`
is enough to catch authoring errors.

## 8. Debugging map

| Symptom                             | Likely cause                                                | Fix                                                                             |
| ----------------------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Validation: "Unknown block"         | Missing namespace or mod block                              | Use a vanilla id; check properties                                              |
| Validation: "Unknown property"      | Property not on that block                                  | Check the block's state list                                                    |
| Validation: invalid value           | Value outside the allowed set                               | Use an allowed string, e.g. `facing=east`                                       |
| Scene ends too early                | `markAsFinished` reached before the last hold               | Add `idle()` before it                                                          |
| Text disappears before it is read   | Text duration shorter than the following idles / scene ends | Increase duration and add a hold                                                |
| Change appears one beat late        | Block change is non-blocking and scheduled after an idle    | Move it before the `idle` that should show it                                   |
| Section is invisible                | Selection outside level bounds, or fade still 0             | Check coordinates; hold after the reveal                                        |
| Faces missing between sections      | Sections were meshed separately                             | Reveal them in one selection, or accept the seam                                |
| Link resolves to null               | The creating instruction has not ticked yet                 | Use the link after the first `idle`, or use `showIndependentSectionImmediately` |
| Block change does not show          | Custom callback wrote the level without a redraw            | Use builder methods, or call a redraw/rebuild in the host                       |
| Scene differs after seeking         | Storyboard mutates captured state                           | Move logic into instructions/callbacks                                          |
| Nothing renders in a no-GPU browser | Expected                                                    | Ensure the host's transcript path works                                         |

For API details, read `references/api.md`. For direction and pacing rules, read
`references/design.md`. For complete scene patterns, read `references/recipes.md`. For the host
runtime contract, read `references/integration.md`.
