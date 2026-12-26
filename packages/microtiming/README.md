# @gtmc/microtiming

A lightweight Minecraft 1.20.1 redstone simulator for interactive schematic previews. At build time it loads a `.litematic` file and an interaction sidecar, simulates every declared interaction branch into a finite state graph, and publishes content-addressed JSON objects. The browser plays those objects back and does not run the simulator.

The package entry `@gtmc/microtiming` (`compile`) is Node-side. `@gtmc/microtiming/wire` is browser-safe: it holds the artifact types and the trace builder used by the CLI text export and the article log panel. `@gtmc/microtiming/edit` edits interaction JSON as text and keeps its formatting; it carries no game data and does not validate the result.

## CLI

```sh
# from the workspace root
vpx packages/microtiming/src/cli.ts \
  --blueprint farm.litematic \
  --interaction farm.interaction.json \
  --out dist/sim \
  [--trace traces] [--trace-mode compact|full] [--trace-style tree|indent] \
  [--trace-effective-only] [--trace-indexed-labels]
```

| Flag | Default | Effect |
| --- | --- | --- |
| `--blueprint <file>` | required | Input `.litematic` (Litematica format 5 to 7, data versions 2566–4671, i.e. 1.16–1.21.11, converted to 1.20.1 on import). Missing block properties take the default state; pending scheduled ticks are dropped. Items with a custom `max_stack_size` and primed TNT with a custom `explosion_power` are rejected. |
| `--interaction <file>` | required | Interaction sidecar JSON. |
| `--out <dir>` | required | Output root for publication objects. Existing objects are not rewritten. |
| `--trace <dir>` | off | Also write a readable trace and a JSONL trace per branch. |
| `--trace-mode` | `compact` | `compact` folds update plumbing and hides no-op events; `full` shows every queue, updater, and callback step. |
| `--trace-style` | `tree` | `tree` draws branch glyphs; `indent` uses two-space nesting. |
| `--trace-effective-only` | off | Drop lines that changed nothing. Compact mode keeps failure diagnostics. |
| `--trace-indexed-labels` | off | Label blocks as `Observer#2` instead of `Observer (0,5,1)` where an index exists. |

The trace flags require `--trace` and affect only the `.txt` files; JSONL output is the same in every mode.

On success the CLI prints the manifest path relative to `--out` (`<sha256>/manifest.json`) and exits 0. Invalid flags print the usage line and exit 2. A simulation or validation error prints one JSON line `{ code, message, ...details }` to stderr and exits 1.

Trace files are written directly into the trace directory, one pair per branch:

| Branch | Files |
| --- | --- |
| Action at a root | `<action-id>-<branch-id>.txt`, `.jsonl` |
| Door without a declared half | `<action-id>-<branch-id>-lower.*` and `-upper.*` |
| Automatic (`next`) | `auto-<branch-id>.txt`, `.jsonl` |

`<branch-id>` is the branch ID from the manifest.

### Init

```sh
vpx packages/microtiming/src/cli.ts init --blueprint farm.litematic [--out farm.interaction.json] [--force]
```

Writes a starting sidecar next to the schematic (`--out` is required when the file does not end in `.litematic`) and refuses to overwrite an existing one without `--force`:

- `bounds` is the union of all regions.
- Every block a player can click becomes an action `<type>-<n>` (`door-1`, `note-block-2`), numbered per type in y, z, x order. A door is declared at its lower half. Blocks whose action cannot run in the schematic's state, such as an iron door (`cannot_open_by_hand`) or a pressed button (`already_powered`), are listed as skipped.
- `defaultRoot` is `cold` and `explore` is `{}`.
- Blocks the simulator has no rules for, or whose saved state 1.20.1 lacks (a powered mob head, a waterlogged barrier), stop `init` with one `E_UNSUPPORTED_MECHANISM`: `details.blocks` lists each block with its count and first position in schematic coordinates, and with its state when only that state is unsupported (`minecraft:barrier[waterlogged=true]`). Building with an interaction file, in graph or live mode, reports the same list for the blocks inside its `bounds`.

It prints the actions and skipped blocks, then builds the graph and prints its node and branch counts. A build error keeps the written file and exits 1 like the compile command; when torches burn out it also suggests `redstoneTorchNoBurnout`.

### Summary

```sh
vpx packages/microtiming/src/cli.ts summary --blueprint farm.litematic --interaction farm.interaction.json
```

Builds the graph and prints every node: its labels, its kind (`on`, `next`, `stop`, `random`, `fork`), the blocks that differ from the schematic, and each outgoing branch with its target and duration.

```text
4 nodes, 8 branches
[cold] on (default root)
  comparator-door -> cold.comparator-door, 6 gt
  torch-door -> cold.torch-door, 6 gt
[cold.comparator-door] on
  changes from cold:
    (2,0,0) oak_door open=false -> open=true
    (2,1,0) oak_door open=false -> open=true
  comparator-door -> cold, 6 gt
  torch-door -> cold.comparator-door.torch-door, 6 gt
  …
```

### Explore

```sh
vpx packages/microtiming/src/cli.ts explore \
  --blueprint farm.litematic --interaction farm.interaction.json [--write] [--fresh]
```

The command prints the expanded sidecar JSON, or replaces the input sidecar with `--write`.
The output replaces `explore` with ordinary `nodes`. Use `--actions <id,...>` to choose
which actions to try. To start over from the blueprint, `--fresh` discards all existing nodes.

## Interaction sidecar

```json
{
  "bounds": { "min": [-3, -3, -3], "max": [3, 9, 5] },
  "defaultRoot": "cold",
  "actions": {
    "reset": { "type": "note_block", "at": [0, 0, 1] },
    "set": { "type": "note_block", "at": [0, 2, 1] }
  },
  "nodes": {
    "cold": { "on": { "set": { "to": "set" }, "reset": { "to": "cold" } } },
    "set": { "on": { "set": { "to": "set" }, "reset": { "to": "cold" } } }
  }
}
```

| Field | Meaning |
| --- | --- |
| `mode` | `"graph"` (default) builds a branch graph. `"live"` accepts the same bounds, placement offset, actions, bots and rules, does not need `defaultRoot`, and rejects `nodes`, `explore` and `randomSamples`. The build runs 1,200 ticks from the initial state, clicking each action once in ID order at evenly spaced times, then publishes the initial snapshot instead of a graph. `--trace` is unavailable. |
| `seed` | Live mode only. Integer from 0 to 2³¹ − 1, default 0. Controls randomness in the smoke run. |
| `bounds` | Inclusive simulation domain in schematic coordinates. Outside it the world is constant air: reads return air and writes are dropped, so a block pushed out or water flowing out disappears. Bounds may extend past the schematic. The layer below `min.y` counts as a solid floor, so blocks on the bottom layer have support. |
| `placementOffset` | Optional `[x, y, z]` added to bounds and action positions. Default `[0, 0, 0]`. |
| `defaultRoot` | In graph mode, the label assigned to the schematic's initial state. It must declare `on` or be expanded by `explore`. |
| `actions` | Action ID → `{ type, at, half?, cutUnpress? }`. `type` is `button`, `lever`, `note_block`, `door`, `fence_gate`, or `trapdoor`. `half` (`lower` / `upper`) is for doors only; without it, graph mode checks both halves and the live smoke run clicks the lower half. `cutUnpress: true` is for buttons only: once the button's release scheduled tick is the only pending work, the tick is dropped (traced as `tileTick.cut`) and the button stays pressed. If anything else is still pending when the release comes due, the button releases as usual. |
| `nodes` | Label → exactly one of the forms below. |
| `explore` | Optional `{ "actions": ["<id>", ...] }`, instead of `nodes`. Use `{}` to try every declared action. Actions run in ID order until the structure is quiet, reaches a known state, or repeats a state seen earlier in the same branch; a repeat at ticks s and t becomes a `next` node at tick s with a `t - s` tick branch back to itself. A new state is named `<source>.<action>`; unavailable actions are skipped. A generated node with no usable action is a stop. Exploration ends when no new state appears, so endless clocks build as cycles. |
| `explore.enumerate` / `explore.seeds` | How randomness builds; at most one. `enumerate: true` (default) branches at every random draw: discrete choices (dispenser slot, bone meal, composter, block loot) expand fully, generation streams (tree shapes, explosions, drop positions, TNT launch) take `randomSamples` seeded samples (default 4, `1…16`). `seeds: N` (`1…8`) forks N seeds after each click and whenever a state repeats; between forks every draw comes from the seed, so branching stays bounded. `randomSamples` is rejected with `seeds`. A click whose own update draws randomness (a button next to TNT) leads to a random node with the same blocks, whose branches replay the click. |
| `bots` | Optional bot ID → `{ use, place: { block, at }, stage?, when?, delay? }`: a carpet fake player in the entity tick list. `use` is `once`, `continuous`, or `interval N` as in `/player … use`. `place.block` is a full block state (`minecraft:oak_sapling[stage=0]`) placed at the first of `place.at` (1…64 positions) that is air and can hold it. `stage` is `entity` (default) or `playerAction` (between ticks, after clicks). `when` is a list of `{ at, props }`; the bot acts only while every listed block has all listed property values, e.g. a lever `{ "powered": "true" }`. `delay` (`0…72000`, default `0`) holds the bot back for that many ticks after `when` starts holding, so a machine can warm up first; the count restarts whenever a condition fails. |
| `rules` | Optional rules, all `false` by default. Carpet rules: `hopperCounters`, `hopperCountersUnlimitedSpeed`, `hopperNoItemCost`, `dispenserNoItemCost`, `dropperNoItemCost`, `explosionNoBlockDamage` (explosions push and damage entities but destroy no blocks). Simulator rules: `redstoneTorchNoBurnout` (torches never burn out, so repeated clicks reach the same states instead of a burnout cycle), `leavesNoDecay` (leaves never decay). |
| `gamerules` | Optional game rules: `doTileDrops` (default `false`, unlike vanilla). With `false`, broken blocks drop nothing; containers still spill their contents. Dropped items keep moving for thousands of ticks, so a structure that breaks blocks with `true` rarely closes; `E_EDGE_TICK_LIMIT` then carries a `hint`. `randomTickSpeed` (default `3`, `0…4096`) scales how long a quiet state waits for a random tick; `0` disables random ticks. |
| `frameWorkLimit` | Optional work budget per tick frame (default `32768`, `1…1048576`): scheduled tick requests and executions, block events, NC/PP calls, and ticker visits each count once. A frame over budget fails with `E_TICK_WORK_LIMIT`. Large machines (tree farms, item sorters) need more; raise it to their measured peak. |
| `lightLevel` | Optional light level at every position (default `15`, `0…15`): vanilla `World#getLightLevel`, sky light after the time of day, combined with block light. Light does not spread and is not blocked. Saplings grow on a random tick only at `9` or above; bone meal ignores light. Block light alone counts as `0`, so snow never melts. |

- `{ "on": { "<action>": { "to": "<node>", "ticks": "quiet" } } }`: a root that offers interactions. `ticks` is `"quiet"` (default: run until no scheduled tick, block event, or moving piston remains) or a fixed `0…1200` (`0` runs only the click).
- `{ "next": { "to": "<node>", "ticks": 8 } }`: an automatic branch with fixed `ticks` (`1…1200`). Cycles are formed by pointing back to an earlier node and repeat until the reader pauses or resets. The build simulates each branch once, so cycles never loop at build time.
- `{ "stop": true }`: a terminal node.

Node labels match `^[a-z][a-z0-9.-]{0,127}$`; action IDs match `^[a-z][a-z0-9-]{0,47}$`. Nodes are identified by world state: two labels that reach the same state are the same node, and every arrival at a label must produce the same state. Note-block pitch is ignored for identity. Interactions are available only at `on` roots; a running branch is never interrupted by another interaction.

Validation errors use codes such as `E_INTERACTION_SCHEMA`, `E_UNKNOWN_ACTION`, `E_UNKNOWN_NODE`, `E_UNREACHABLE_NODE`, `E_ACTION_TARGET` (with `details.reason`, e.g. `already_powered`, `invalid_support`, `cannot_open_by_hand`), `E_TARGET_STATE_MISMATCH`, and `E_UNSUPPORTED_MECHANISM`. See `src/errors.ts` for the full list.

## Simulation model

Each game tick runs scheduled ticks, then random ticks, then block events, then entities, then block entities (moving pistons, hoppers, furnaces). Scheduled ticks keep vanilla ordering by trigger tick, priority, and registration order within one shared scheduler; a schematic counts as one chunk. Neighbor updates (NC) and post-placement updates (PP) go through a model of vanilla's chained neighbor updater, so the trace can rebuild the causal tree from the flattened updater stack. A TNT explosion runs inside the TNT's entity tick.

Randomness is not Java's world RNG: draws branch (`enumerate`) or come from a seed derived from the seed number and the current state (`seeds`). Randomness is only explored with `explore`. Sounds and game events are not simulated; note-block particles are recorded.

When a branch exceeds the tick limit, the error lists what kept changing over the last 40 ticks (`details.changing`); when the graph exceeds the node limit, it names the closest existing node and how the new state differs (`details.nearest`, `details.differences`). A structure closes only if it returns to an earlier state: route outputs into infinite outputs and clear leftovers.

Supported mechanics: buttons, levers, note blocks, doors, fence gates, trapdoors (not waterlogged ones that open or close); redstone dust, blocks, lamps, torches (including burnout), repeaters, comparators, observers; pistons, sticky pistons, slime and honey; rails; chests, trapped chests, barrels, shulker boxes, hoppers, composters, furnaces, droppers, and dispensers (default behavior, bone meal, TNT); TNT and TNT explosions; item entities, minecarts and hopper minecarts; block drops from vanilla loot tables; stairs, fences, panes, walls, and leaves. Passive blocks come from the checked-in material table `src/rules/data/materials-1.20.1.json`, loot from `src/rules/data/loot-1.20.1.json` (regenerate both with `tools/gamedata`). Flowing fluids (a change that would make water flow is an error), mobs, TNT minecarts, fire, other special dispenser behaviors, and broken shulker boxes with contents are rejected or not modeled; boats are fixed obstacles and an explosion reaching one is an error.

Build limits: 64 nodes, 128 branches, 1,200 game ticks per branch, 8,192 ticks in total, 1,048,576 cells in the domain, and 32 MiB of published objects.

## Published objects

Every object is stored at `<sha256>/<kind>.<ext>` and deduplicated by content. JSON objects are canonical: sorted keys, no whitespace, trailing LF.

| Object | Content |
| --- | --- |
| `manifest.json` | `blueprint` ref, `bounds`, `placementOffset`, `actions`, `defaultRootNodeId`, `nodes` (node ID → snapshot plus `on` / `next` / `stop`), `branches` (branch ID → source, target, end kind, and one `track` or door `doorTracks`), and `blockIndexes`. |
| `blueprint.litematic` | The input schematic, unchanged. |
| `snapshot.json` | Display cells of a node that differs from the schematic. |
| `core.json` | Per frame (entry frame + one per game tick): the net block changes and note particles. Moving pistons carry render data with progress. |
| `events.json` | Per frame: the ordered event log used for traces and event-level playback. |

`blockIndexes` maps a block ID to the schematic positions of blocks mentioned in any event, in order of first mention; `Observer#2` is the second entry under `minecraft:observer`.

The `wire` subpath carries the shapes of those objects (`InteractionManifest`, `Core`, `Events`) and the trace builder. The package only writes artifacts; it never reads them back.

## Traces

```ts
import { buildTrace, buildTraceView, formatTraceText, formatTraceJsonl } from "@gtmc/microtiming/wire"

const frames = buildTrace(core, events, { placementOffset, blockIndexes: manifest.blockIndexes })
const jsonl = formatTraceJsonl(frames)
const view = buildTraceView(frames, { mode: "compact", effectiveOnly: false })
const text = formatTraceText(view, { style: "tree", indexedLabels: true })
```

`buildTraceView` returns a serializable tree (`TraceViewFrame[]`) shared by the text renderers and the frontend log panel. Each node carries its `kind`, `text`, `block`, `label`, `effective`, the source `eventIds` (`[tick, seq]`), and `children`.

### Text

Compact tree output:

```text
[游戏刻 6]
[Observer (0,5,1)] 执行计划刻事件 @计划刻：
├── 状态改变：powered=true
├── 添加计划刻事件（到期刻 8，+2）
└── 发出 NC 更新：更新核 (0,6,1)
    * [西, 东, 上] [无效]
    * 北 → Dropper (0,6,0)
      ├── 添加计划刻事件（到期刻 10，+4）
      └── 状态改变：triggered=true
    * 南 → Comparator (0,6,2)
      └── 添加计划刻事件（到期刻 8，+2）
    * NC 更新完成 *
```

- An NC or PP update with several directions is one node; its directions are `*` lines without branch glyphs. Consecutive ineffective directions collapse into one `[无效]` run, in vanilla order; an effective direction expands its consequences as a tree.
- Compact mode puts the player action in the tick header, hides queue queries and dequeues, updater registrations, no-op callbacks, piston progress steps, and updates where no direction had an effect. It keeps registration and execution failures: duplicate scheduled ticks or block events, callbacks skipped because the block changed, and block events whose callback returned false (`extend_unpowered`, `retract_powered`, `push_failed`, …).
- Ticks with nothing left to show are omitted.

### JSONL

One event per line, in recorded order. Every row has `tick` (0 is the entry frame, before the first game tick), `seq`, `kind`, `label`, `effective`, and `depth` (causal nesting). Ordinary events also have `phase`, `parent`, `updateEntryId`, `fromEventId`, `sourcePos`, and `targetPos`. Positions are simulation coordinates.

| `kind` group | Events |
| --- | --- |
| Player | `action.begin`, `action.end` |
| Scheduled tick | `tileTick.enqueue`, `tileTick.duplicate`, `tileTick.reject`, `tileTick.dequeue`, `tileTick.query`, `tileTick.limit`, `tileTick.execute.begin`, `tileTick.execute.end`, `tileTick.skip` |
| Block event | `blockEvent.enqueue`, `.duplicate`, `.reject`, `.dequeue`, `.skip`, `.execute.begin`, `.execute.end` (`handled`, `reason` when false) |
| Updates | `update.enqueue`; `nc.call`, `nc.dispatch`, `nc.respond.begin`, `nc.respond.end`, `nc.drop`; `pp.call`, `pp.respond.begin`, `pp.respond.end`, `pp.drop` |
| World | `world.write`, `world.comparatorOutput`, `world.inventory`, `dispense`, `torch.burnout`, `counter.add` |
| Moving piston | `ticker.register`, `.remove`, `.skip`, `.execute.begin`, `.execute.end` |
| Entity | `entity.spawn`, `entity.remove`, `entity.merge`; `transfer.begin`, `transfer.end`; `explosion.begin`, `explosion.end` |
| Random | `random.pick`, `random.sample`, `random.seed`; `randomTick.begin`, `randomTick.end` |
| Effect | `noteParticle` |

A row is effective when it changes the world (block, inventory, comparator output, piston progress, particle) or registers a scheduled tick, block event, or ticker, or when any of its descendants is effective. The field set of each kind is defined in `src/wire/types.ts`.

## Node API

```ts
import { compile, objectPath } from "@gtmc/microtiming"

const publication = compile({ blueprint, sidecar }) // Uint8Array inputs, synchronous
for (const object of publication.objects.values()) write(objectPath(object), object.bytes)
```

`compile` throws `SimError` with a `code` and `details`. It returns the manifest and the objects to write. A graph publication also keeps the payloads, so callers never re-read the bytes they just produced:

```ts
if ("runs" in publication) {
  // Keys of `manifest.branches`. `upper` is null unless the branch has `doorTracks`.
  const { lower, upper } = publication.runs.get(branchId)!
  const { core, events } = lower
  // Keys of `manifest.nodes`.
  const { cells } = publication.snapshots.get(nodeId)!
}
```

## Development

```sh
pnpm --filter @gtmc/microtiming run test
pnpm --filter @gtmc/microtiming run typecheck
```

Tests build their schematics in memory and do not need the Minecraft source checkout or files outside the repository.
