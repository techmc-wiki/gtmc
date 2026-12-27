---
name: interactive-litematic
description: Turn a `.litematic` schematic in a GTMC article into an interactive redstone preview — write its `.interaction.json` sidecar with the `@gtmc/microtiming` CLI (init, explore, summary), pick the reader's clicks, set simulator rules, build and debug it. Use when the user wants a schematic in an article to be clickable or simulated, mentions interaction files, sidecars, `::litematica`, micro-timing demos, or a microtiming build error code (`E_TARGET_STATE_MISMATCH`, `E_ACTION_TARGET`, …).
---

# Interactive schematics in GTMC articles

An article embeds a schematic with `::litematica{url="..."}`. If the schematic has a sibling
`<name>.interaction.json`, the content build simulates it with `@gtmc/microtiming` and the page
shows an interactive player: the reader clicks a button, lever, note block, door, fence gate or
trapdoor, and watches the structure tick by tick with a scheduled-tick / block-event log. Without
a sidecar the page shows the ordinary 3D viewer.

In graph mode, all simulation happens at build time. The sidecar declares **which clicks exist**;
the simulator plays each click from each settled state into a finite graph, and the browser only replays it.

Use `"mode": "live"` for large machines, random growth, or clocks that never close into a finite
graph. Keep the actions and rules, omit the graph fields, and build with `--out`. The build runs a
1,200-tick smoke test and publishes an initial snapshot; the web player does not yet play it.
`explore` and `summary` do not apply.

CLI reference and the full sidecar schema: `packages/microtiming/README.md`. Read it when this
skill does not answer a field-level question.

## Before anything: what should the reader try?

Decide in one sentence what the reader learns by clicking, e.g. "opening the left door turns the
torch off, but a note block does not". That sentence decides which blocks become actions, what to
name them, and whether every combination of clicks is worth offering.

- Offer only clicks that serve the lesson. A lever used as a stand-in for "some signal" is an
  action; a decorative trapdoor is not.
- Name actions after their role in the lesson (`torch-door`, `set`, `reset`), not after the block.
- Keep the structure small. Every extra click multiplies the states (limit: 64 nodes, 128
  branches).

## Workflow

Run commands from the gtmc workspace root. Paths in `url` are relative to the articles
repository root, never to the article file.

### 1. Place the schematic

Put the file under the topic's `litematic/` folder and embed it where the old illustration was:

```md
::litematica{url="MicroTiming/litematic/redstone_torch&comparator.litematic"}
```

Requirements: Litematica format 5 to 7, Minecraft 1.16–1.21.11 (read as 1.20.1). Blocks load as saved:
pending scheduled ticks in the file are dropped, and a block whose state disagrees with its
neighbors or power (a BUD) keeps it until an update reaches it.

### 2. Generate the sidecar

```sh
vpx packages/microtiming/src/cli.ts init --blueprint <dir>/<name>.litematic
```

`init` writes `<dir>/<name>.interaction.json` (refuses to overwrite without `--force`):

- `bounds` covers the whole schematic; the layer below it counts as solid floor.
- every interactable block becomes an action named `<type>-<n>` (`door-1`, `note-block-2`),
  numbered per type bottom-up (y, then z, then x). A door is declared once, at its lower half.
- blocks whose click cannot run are listed as `skipped` with the reason, e.g. an iron door:
  `cannot_open_by_hand`, a pressed button: `already_powered`.
- `"explore": {}` — every settled state offers every action.

It then test-builds the graph and prints the node and branch counts, or the error.

### 3. Rename and prune actions

Edit the sidecar by hand:

- Rename IDs (`^[a-z][a-z0-9-]{0,47}$`) to lesson names.
- Delete actions the reader should not have.
- Door: add `"half": "upper"` or `"lower"` only if the two halves must behave differently;
  otherwise both halves are simulated and must reach the same state.
- Button that should stay pressed once nothing else is pending: `"cutUnpress": true`.

### 4. Keep `explore`

Leave `"explore": {}` in place. It is the recommended form: the simulator finds every state the
reader can reach, offers each action wherever it can run, ends a branch when the structure is
quiet, and turns repeating clocks into cycles. Nothing has to be kept in sync by hand when the
schematic or the action list changes, and it is the only form that supports randomness.

To offer only some actions, narrow it instead of writing nodes:

```json
"explore": { "actions": ["set", "reset"] }
```

Generated state names look like `cold.torch-door.comparator-door`; the reader never sees them,
so do not rewrite the sidecar just to rename states.

Hand-written `nodes` are the exception, for a lesson `explore` cannot express:

- a click that must be available only in some states;
- an automatic `next` branch with a fixed tick count, or a `stop` state.

In that case expand the explored graph once and edit the result instead of writing nodes from
scratch:

```sh
vpx packages/microtiming/src/cli.ts explore --blueprint <file> --interaction <file> --write
```

Node forms: `{ "on": { "<action>": { "to": "<node>" } } }`, `{ "next": { "to", "ticks" } }`,
`{ "stop": true }`. Labels match `^[a-z][a-z0-9.-]{0,127}$`. Nodes are identified by world
state, so two labels that reach the same blocks are the same node, and `to` must name the state
the click really reaches. Note-block pitch is ignored for identity. A sidecar with randomness
cannot be expanded (`E_RANDOM_NEEDS_EXPLORE`).

### 5. Check the graph

```sh
vpx packages/microtiming/src/cli.ts summary --blueprint <file> --interaction <file>
```

It prints every state, how its blocks differ from the schematic, and every click with its target
and duration. Read it against the lesson sentence: each click should reach the state you
expect, and nothing should be missing or extra.

For the tick-by-tick story of one click, compile with traces and read the `.txt` files:

```sh
vpx packages/microtiming/src/cli.ts --blueprint <file> --interaction <file> \
  --out .tmp/microtiming --trace .tmp/microtiming/trace [--trace-mode full]
```

### 6. Build and preview

In `apps/web`: `pnpm build:content`, then restart the dev server with `.next/cache` removed.
The build log line `microtiming-assets.generated compiled=… referenced=… rejected=…` and
`apps/web/data/microtiming-index.json` show which schematics became interactive; an entry with `error`
renders as the ordinary viewer.

## Rules and game rules

Set them under `"rules"` / `"gamerules"` only when the lesson needs them; all default to off.

- `redstoneTorchNoBurnout` — torches never burn out. Needed when the reader may toggle a torch
  repeatedly (doors opened and closed, levers flipped); otherwise repeated clicks end in a
  burnout state that differs from the one declared, or the graph never closes.
- Carpet: `hopperCounters`, `hopperCountersUnlimitedSpeed`, `hopperNoItemCost`,
  `dispenserNoItemCost`, `dropperNoItemCost`, `explosionNoBlockDamage` — for item and TNT
  machines that must return to their starting state.
- `leavesNoDecay` — leaves never decay. Use when leftover tree leaves would add random-tick
  branches that the lesson does not care about.
- `gamerules.doTileDrops` — off by default; turn on only if dropped items are part of the lesson.
- `gamerules.randomTickSpeed` — vanilla default `3`; `0` disables every random tick (saplings
  grow only by bone meal, leaves never decay).
- `frameWorkLimit` (top level, default `32768`) — raise it when a large machine fails with
  `E_TICK_WORK_LIMIT`; the error's `tick` and `phase` show where.
- `lightLevel` (top level, `0`–`15`, default `15`) — one light level for the whole schematic;
  below `9` saplings grow only by bone meal.

Outside `bounds` the world is constant air: blocks pushed out and water flowing out disappear.
Extend `bounds` past the schematic only when the lesson needs what happens out there.

## Errors

The CLI prints one JSON line `{ code, message, ...details }`.

| Code | Usual cause | Fix |
| --- | --- | --- |
| `E_TARGET_STATE_MISMATCH` | A declared `to` is not the state the click reaches; `firstDifference` names the field | Point `to` at the right node, or use `explore`. `burnout.length` → set `redstoneTorchNoBurnout` |
| `E_ACTION_TARGET` | The action's block cannot be clicked in that state (`type_mismatch`, `already_powered`, `invalid_support`, `cannot_open_by_hand`) | Fix `at`, remove the action from that node, or fix the schematic |
| `E_UNREACHABLE_NODE` / `E_UNKNOWN_NODE` / `E_UNKNOWN_ACTION` | Typo or orphan in hand-written nodes | Fix the label; run `summary` |
| `E_GRAPH_NODE_LIMIT` / `E_GRAPH_EDGE_LIMIT` | Too many reachable states or clicks; `details.nearest` and `details.differences` show the closest existing state | Remove actions, add rules, shrink the structure |
| `E_DOOR_HALF_STATE_MISMATCH` | Clicking the upper and the lower half of a door ends in different states | Declare `half` on the action |
| `E_INITIAL_STATE_INCOMPLETE` | A block without support (a torch or rail on air), or a comparator or container lacks its block entity data; `pos` and the message say which | Fix the block in game and re-export the schematic |
| `E_EDGE_TICK_LIMIT` | A click never settles within 1,200 ticks; `details.changing` lists what kept moving | Give it a fixed `ticks`, break the clock, or let `explore` find the cycle |
| `E_UNSUPPORTED_MECHANISM` | A block or behaviour the simulator does not model | Replace the block; see "Supported mechanics" in the README |
| `E_INTERACTION_SCHEMA` / `E_INTERACTION_JSON` | Malformed sidecar; `pointer` locates it | Fix the field |

## Do not

- Do not hand-write `bounds` or coordinates; use `init`, then edit.
- Do not encode things the simulator ignores: sound, note pitch, item names.
- Do not expect a click during a running branch; the reader can click only when the structure is
  quiet.
- Do not keep the old image next to the interactive schematic unless the article needs both.
