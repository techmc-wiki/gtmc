import {
  type Config,
  EditError,
  incompatibleKeys,
  type Mode,
  modeOf,
  removeAction,
  setMode,
} from "@gtmc/microtiming/edit"
import {
  ACTION_ID,
  ACTION_TYPES,
  type ActionType,
  type DoorHalf,
  isRecord,
  NODE_LABEL,
  type Pos,
} from "@gtmc/microtiming/wire"

export type Panel = "actions" | "run" | "rules" | "range" | "bots"

const PANELS: Record<string, Panel> = {
  actions: "actions",
  bots: "bots",
  mode: "run",
  defaultRoot: "run",
  seed: "run",
  randomSamples: "run",
  explore: "run",
  rules: "rules",
  gamerules: "rules",
  lightLevel: "rules",
  frameWorkLimit: "rules",
  bounds: "range",
  placementOffset: "range",
}

/** The panel that owns a failing field, by its top-level key. */
export function panelOf(pointer: string): Panel | null {
  const key = pointer.split("/")[1]
  return key !== undefined && Object.hasOwn(PANELS, key) ? PANELS[key]! : null
}

export interface Invalid {
  pointer: string
  message: string
}

/** The message about `pointer` or anything below it. */
export function invalidAt(invalid: Invalid | undefined, pointer: string): string | undefined {
  return invalid && `${invalid.pointer}/`.startsWith(`${pointer}/`) ? invalid.message : undefined
}

/** Compares parsed JSON. */
export function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

export function isPosition(value: unknown): value is Pos {
  return Array.isArray(value) && value.length === 3 && value.every(Number.isSafeInteger)
}

function table(value: unknown): Config {
  return isRecord(value) ? value : {}
}

/** A group to write into, created when the file has none. */
function group(draft: Config, key: string): Config {
  const value = (draft[key] ??= {})
  if (!isRecord(value)) throw new EditError({ code: "notObject" })
  return value
}

// Single settings

export interface Limits {
  readonly min: number
  readonly max: number
  /** What the simulator uses when the file says nothing. */
  readonly usual?: number
}

export const NUMBERS = {
  "/seed": { min: 0, max: 2 ** 31 - 1, usual: 0 },
  "/randomSamples": { min: 1, max: 16, usual: 4 },
  "/explore/seeds": { min: 1, max: 8 },
  "/gamerules/randomTickSpeed": { min: 0, max: 4096, usual: 3 },
  "/lightLevel": { min: 0, max: 15, usual: 15 },
  "/frameWorkLimit": { min: 1, max: 1_048_576, usual: 32_768 },
} as const satisfies Record<string, Limits>

/** Rules that are either on or off, and off unless the file turns them on. */
export const SWITCHES = [
  "/rules/hopperCounters",
  "/rules/hopperCountersUnlimitedSpeed",
  "/rules/hopperNoItemCost",
  "/rules/dispenserNoItemCost",
  "/rules/dropperNoItemCost",
  "/rules/explosionNoBlockDamage",
  "/rules/redstoneTorchNoBurnout",
  "/rules/leavesNoDecay",
  "/gamerules/doTileDrops",
] as const

type SwitchPointer = (typeof SWITCHES)[number]
/** Seeds are written with `setRandomness`, because they exclude the samples. */
export type NumberPointer = Exclude<keyof typeof NUMBERS, "/explore/seeds">

function split(pointer: string): [group: string | undefined, key: string] {
  const [first, second] = pointer.slice(1).split("/") as [string, string?]
  return second === undefined ? [undefined, first] : [first, second]
}

/** The value in the file, unchecked. Undefined when the file leaves it out. */
export function settingAt(config: Config, pointer: keyof typeof NUMBERS | SwitchPointer): unknown {
  const [parent, key] = split(pointer)
  return parent === undefined ? config[key] : table(config[parent])[key]
}

/** A setting at its default leaves no key, and a group without settings leaves none either. */
export function writeSetting(draft: Config, pointer: NumberPointer, value: number): void
export function writeSetting(draft: Config, pointer: SwitchPointer, value: boolean): void
export function writeSetting(
  draft: Config,
  pointer: NumberPointer | SwitchPointer,
  value: number | boolean,
): void {
  const [parent, key] = split(pointer)
  const settings = parent === undefined ? draft : group(draft, parent)
  const usual = typeof value === "number" ? NUMBERS[pointer as NumberPointer].usual : false
  if (value === usual) delete settings[key]
  else settings[key] = value
  if (parent !== undefined && !Object.keys(settings).length) delete draft[parent]
}

/** The whole number a reader typed, or undefined when it is not one the simulator accepts. */
export function readWhole(text: string, { min, max }: Limits): number | undefined {
  const digits = text.trim()
  if (!/^-?\d+$/.test(digits)) return undefined
  const value = Number(digits)
  return value >= min && value <= max ? value : undefined
}

// Mode, exploration and randomness

/** Undefined when the file names a mode that does not exist. */
export function runMode(config: Config): Mode | undefined {
  const { mode } = config
  return mode === undefined || mode === "graph" || mode === "live" ? modeOf(config) : undefined
}

/** JSON pointers of the settings that go away when the file changes to `mode`. */
export function lostSettings(config: Config, mode: Mode): string[] {
  return incompatibleKeys(config, mode).flatMap((key) => {
    const { [key]: value } = config
    if (key !== "explore" || !isRecord(value)) return [`/${key}`]
    // Listing every outcome is the default, so nothing is lost with it.
    return Object.keys(value).flatMap((name) =>
      name === "enumerate" && value[name] === true ? [] : [`/explore/${name}`],
    )
  })
}

/** Whether a graph can start at a state of this name. A live file may hold any value. */
function isRoot(value: unknown): value is string {
  return typeof value === "string" && NODE_LABEL.test(value)
}

/**
 * JSON pointers of the settings the current mode cannot use. Empty when the mode only lacks
 * something it needs, null when nothing is wrong. `applyMode` repairs both.
 */
export function modeLeftovers(config: Config): string[] | null {
  const mode = runMode(config)
  if (mode === undefined) return null
  const keys = incompatibleKeys(config, mode)
  if (keys.length) return keys.map((key) => `/${key}`)
  const incomplete =
    mode === "explore" && (config.explore === undefined || !isRoot(config.defaultRoot))
  return incomplete ? [] : null
}

/** Changes the mode, or repairs the file when it already has this mode. */
export function applyMode(draft: Config, mode: Mode): void {
  if (mode === "live") setMode(draft, { mode })
  else if (mode === "explore") {
    const { defaultRoot } = draft
    setMode(draft, { mode, root: isRoot(defaultRoot) ? defaultRoot : "cold" })
  } else {
    for (const key of incompatibleKeys(draft, mode)) delete draft[key]
    if (draft.mode !== undefined) draft.mode = "graph"
  }
}

export interface ExploredAction {
  /** Anything a file can hold. Only a declared name is an action. */
  name: unknown
  declared: boolean
  explored: boolean
}

/** Every declared action, then the entries of the explored list that name none. */
export function exploredActions(config: Config): ExploredAction[] {
  const ids = Object.keys(table(config.actions))
  const { actions: list } = table(config.explore)
  const chosen: unknown[] = Array.isArray(list) ? list : ids
  const picked = new Set(chosen)
  const declared = new Set<unknown>(ids)
  return [
    ...ids.map((name) => ({ name, declared: true, explored: picked.has(name) })),
    ...[...picked]
      .filter((name) => !declared.has(name))
      .map((name) => ({ name, declared: false, explored: true })),
  ]
}

/** Exploring every action leaves no list, so actions added later are explored as well. */
export function setExplored(draft: Config, name: unknown, explored: boolean): void {
  const explore = group(draft, "explore")
  const ids = Object.keys(table(draft.actions))
  const chosen: unknown[] = Array.isArray(explore.actions) ? explore.actions : ids
  const next = chosen.filter((entry) => !sameJson(entry, name))
  if (explored) next.push(name)
  const kept = new Set(next)
  const declared = new Set<unknown>(ids)
  const all = ids.every((id) => kept.has(id)) && next.every((entry) => declared.has(entry))
  if (all) delete explore.actions
  else explore.actions = next
}

export type Randomness = "samples" | "seeds"

/** Undefined when the file sets both kinds, or a value the simulator does not know. */
export function randomnessOf(config: Config): Randomness | undefined {
  const { seeds, enumerate } = table(config.explore)
  if (seeds === undefined) {
    return enumerate === undefined || enumerate === true ? "samples" : undefined
  }
  return enumerate === undefined && config.randomSamples === undefined ? "seeds" : undefined
}

/** A file holds either a number of seeds or a number of samples, never both. */
export function setRandomness(draft: Config, kind: Randomness, count: number): void {
  if (kind === "seeds") {
    const explore = group(draft, "explore")
    delete explore.enumerate
    delete draft.randomSamples
    explore.seeds = count
    return
  }
  const { explore } = draft
  if (isRecord(explore)) {
    delete explore.enumerate
    delete explore.seeds
  }
  writeSetting(draft, "/randomSamples", count)
}

// Actions

/** A block a reader can click. A door is at its lower half. */
export interface ClickableBlock {
  readonly type: ActionType
  readonly at: Pos
}

/** The clickable block at `pos`, which may be the upper half of a door. */
export function clickableAt<T extends ClickableBlock>(
  blocks: readonly T[],
  [x, y, z]: Pos,
): T | undefined {
  return blocks.find(
    ({ type, at }) =>
      at[0] === x && at[2] === z && (at[1] === y || (type === "door" && at[1] === y - 1)),
  )
}

/** The first action declared on a block. A file may name either door half. */
export function actionOn(
  config: Config,
  { type, at: [x, y, z] }: ClickableBlock,
): string | undefined {
  return Object.entries(table(config.actions)).find(([, action]) => {
    const { at } = table(action)
    if (!isPosition(at) || at[0] !== x || at[2] !== z) return false
    return at[1] === y || (type === "door" && at[1] === y + 1)
  })?.[0]
}

/** The positions where a click triggers an action. A door without a declared half has two. */
function clickedPositions(
  blocks: readonly ClickableBlock[],
  { type, at, half }: { type?: unknown; at?: unknown; half?: unknown },
): string[] {
  if (!isPosition(at)) return []
  if (type !== "door") return [at.join()]
  const [x, y, z] = clickableAt(blocks, at)?.at ?? at
  const lower = [x, y, z].join()
  const upper = [x, y + 1, z].join()
  return half === "lower" ? [lower] : half === "upper" ? [upper] : [lower, upper]
}

/** The actions that can wait for a click at the same time as `id`, or as a new action. */
function waitingWith(config: Config, id: string | undefined): Set<unknown> {
  const mode = runMode(config)
  if (mode === "manual") {
    const lists = Object.values(table(config.nodes)).map((node) =>
      Object.keys(table(table(node).on)),
    )
    return new Set(lists.filter((ids) => id !== undefined && ids.includes(id)).flat())
  }
  const explored: unknown = table(config.explore).actions
  if (mode === "explore" && Array.isArray(explored)) {
    return new Set<unknown>(explored.includes(id) ? explored : [])
  }
  return new Set(Object.keys(table(config.actions)))
}

/**
 * Another action that would take the same click as `action`, which is `previous` in the file or
 * new. Actions may share a block when they never wait for a click together.
 */
export function rivalOf(
  config: Config,
  blocks: readonly ClickableBlock[],
  action: ClickableBlock & { readonly half?: DoorHalf | undefined },
  previous?: string,
): string | undefined {
  const waiting = waitingWith(config, previous)
  const positions = new Set(clickedPositions(blocks, action))
  return Object.entries(table(config.actions)).find(
    ([id, other]) =>
      id !== previous &&
      waiting.has(id) &&
      clickedPositions(blocks, table(other)).some((position) => positions.has(position)),
  )?.[0]
}

function freeName(entries: unknown, prefix: string): string {
  let number = 1
  while (Object.hasOwn(table(entries), `${prefix}-${number}`)) number++
  return `${prefix}-${number}`
}

/** The next free action name for a block type, numbered as detection numbers them. */
export function freeActionName(config: Config, type: ActionType): string {
  return freeName(config.actions, type.replaceAll("_", "-"))
}

/** The clickable type of a full block state such as `minecraft:iron_door[half=lower]`. */
export function clickableType(state: string): ActionType | undefined {
  const id = state.replace(/\[.*$/s, "").replace(/^.*:/s, "")
  return ACTION_TYPES.find((type) => id === type || id.endsWith(`_${type}`))
}

/** Whether the entry a form was opened on is gone or no longer what the form shows. */
export function entryChanged(
  config: Config,
  list: "actions" | "bots",
  id: string,
  opened: unknown,
): boolean {
  const entries = table(config[list])
  return !Object.hasOwn(entries, id) || !sameJson(entries[id], opened)
}

export interface RemovalEffects {
  /** Steps of a manual flow that need this action. */
  steps: { from: string; to: unknown }[]
  /** States that only those steps lead to. They go as well. */
  unreachable: string[]
  /** Nothing is left at the start, so the whole flow goes and the file explores by itself. */
  endsFlow: boolean
}

export function removalEffects(config: Config, id: string): RemovalEffects {
  const nodes = table(config.nodes)
  const steps = Object.entries(nodes).flatMap(([from, node]) => {
    const { on } = table(node)
    return isRecord(on) && Object.hasOwn(on, id) ? [{ from, to: table(on[id]).to }] : []
  })
  if (!steps.length) return { steps, unreachable: [], endsFlow: false }
  const after = structuredClone(config)
  removeAction(after, id)
  const { nodes: kept } = after
  if (!isRecord(kept)) return { steps, unreachable: [], endsFlow: true }
  const unreachable = Object.keys(nodes).filter((name) => !Object.hasOwn(kept, name))
  return { steps, unreachable, endsFlow: false }
}

// Bots

/** The states the simulator lets a bot place, but for the other carpets. Trees grow from saplings. */
export const BOT_BLOCKS = {
  oak_sapling: "minecraft:oak_sapling[stage=0]",
  spruce_sapling: "minecraft:spruce_sapling[stage=0]",
  birch_sapling: "minecraft:birch_sapling[stage=0]",
  jungle_sapling: "minecraft:jungle_sapling[stage=0]",
  acacia_sapling: "minecraft:acacia_sapling[stage=0]",
  scaffolding: "minecraft:scaffolding[bottom=false,distance=7,waterlogged=false]",
  snow: "minecraft:snow[layers=1]",
  moss_carpet: "minecraft:moss_carpet",
  white_carpet: "minecraft:white_carpet",
} as const

export const MAX_PLACES = 64
export const INTERVAL: Limits = { min: 1, max: 72_000 }
export const DELAY: Limits = { min: 0, max: 72_000, usual: 0 }
export const BOT_STAGES = ["entity", "playerAction"] as const

export type BotUse = { kind: "once" | "continuous" } | { kind: "interval"; ticks: number }
export type BotStage = (typeof BOT_STAGES)[number]
export interface BotCondition {
  at: Pos
  props: Record<string, string>
  /** The condition in the file, which may have fields this page does not know. */
  source?: Config
}
export interface BotFields {
  block: string
  at: Pos[]
  use: BotUse
  stage: BotStage
  when: BotCondition[]
  delay: number
}
/** A bot as far as it can be read. Null and "" stand for what is missing or wrong. */
export type ReadBot = Omit<BotFields, "use" | "stage" | "delay"> & {
  use: BotUse | null
  stage: BotStage | null
  delay: number | null
}
export interface BotFault {
  field: keyof BotFields
  /** Undefined when the file lacks the field. */
  value: unknown
}

export function readUse(value: unknown): BotUse | null {
  if (value === "once" || value === "continuous") return { kind: value }
  const digits = typeof value === "string" ? /^interval (\d+)$/.exec(value)?.[1] : undefined
  const ticks = digits === undefined ? undefined : readWhole(digits, INTERVAL)
  return ticks === undefined ? null : { kind: "interval", ticks }
}

const isPlainValue = (value: unknown) =>
  typeof value === "string" || typeof value === "boolean" || typeof value === "number"

export function readBot(bot: Config): { fields: ReadBot; faults: BotFault[] } {
  const faults: BotFault[] = []
  const { block, at: places } = table(bot.place)
  if (typeof block !== "string") faults.push({ field: "block", value: block })
  const at = Array.isArray(places) ? places.filter(isPosition) : []
  if (!Array.isArray(places) || !places.length || places.length > MAX_PLACES) {
    faults.push({ field: "at", value: places })
  } else {
    for (const place of places) if (!isPosition(place)) faults.push({ field: "at", value: place })
  }
  const use = readUse(bot.use)
  if (!use) faults.push({ field: "use", value: bot.use })
  const stage =
    bot.stage === undefined ? "entity" : (BOT_STAGES.find((known) => known === bot.stage) ?? null)
  if (!stage) faults.push({ field: "stage", value: bot.stage })
  const when: BotCondition[] = []
  if (bot.when !== undefined && !(Array.isArray(bot.when) && bot.when.length)) {
    faults.push({ field: "when", value: bot.when })
  }
  for (const source of Array.isArray(bot.when) ? (bot.when as unknown[]) : []) {
    const condition = table(source)
    const props = Object.entries(table(condition.props))
    const written = props.length > 0 && props.every(([, value]) => typeof value === "string")
    if (!written || !isPosition(condition.at)) faults.push({ field: "when", value: source })
    if (!isPosition(condition.at)) continue
    when.push({
      at: condition.at,
      // A file often has true for "true". Applying the form writes the text.
      props: Object.fromEntries(
        props.flatMap(([key, value]) => (isPlainValue(value) ? [[key, String(value)]] : [])),
      ),
      source: condition,
    })
  }
  const delay = typeof bot.delay === "number" ? (readWhole(String(bot.delay), DELAY) ?? null) : null
  if (bot.delay !== undefined && delay === null) faults.push({ field: "delay", value: bot.delay })
  return {
    fields: {
      block: typeof block === "string" ? block : "",
      at,
      use,
      stage,
      when,
      delay: bot.delay === undefined ? 0 : delay,
    },
    faults,
  }
}

export function freeBotName(config: Config): string {
  return freeName(config.bots, "bot")
}

/**
 * Adds a bot at the end, or changes `previous` in its place, because the order of the bots is
 * the order in which they act. Writes only what differs from the file.
 */
export function writeBot(
  draft: Config,
  previous: string | undefined,
  name: string,
  { block, at, use, stage, when, delay }: BotFields,
): void {
  if (!ACTION_ID.test(name)) throw new EditError({ code: "invalidActionId", id: name })
  const bots = group(draft, "bots")
  if (name !== previous && Object.hasOwn(bots, name)) {
    throw new EditError({ code: "actionExists", id: name })
  }
  const bot = previous === undefined ? {} : table(bots[previous])
  const { fields: before } = readBot(bot)
  if (!sameJson(before.use, use)) {
    bot.use = use.kind === "interval" ? `interval ${use.ticks}` : use.kind
  }
  bot.place = Object.assign(table(bot.place), { block, at })
  if (before.stage !== stage) {
    if (stage === "entity") delete bot.stage
    else bot.stage = stage
  }
  if (when.length) {
    bot.when = when.map(({ source, at: position, props }) => ({ ...source, at: position, props }))
  } else delete bot.when
  if (before.delay !== delay) {
    if (delay) bot.delay = delay
    else delete bot.delay
  }
  if (previous === undefined || previous === name) bots[name] = bot
  else {
    draft.bots = Object.fromEntries(
      Object.entries(bots).map(([key, value]) => (key === previous ? [name, bot] : [key, value])),
    )
  }
}

export function removeBot(draft: Config, name: string): void {
  const bots = group(draft, "bots")
  delete bots[name]
  if (!Object.keys(bots).length) delete draft.bots
}

/** Whether a text has the form `namespace:name[property=value,…]`. */
export function isBlockState(text: string): boolean {
  const match = /^[a-z0-9_.-]+:[a-z0-9_./-]+(?:\[([^\s[\]]+)\])?$/.exec(text)
  if (!match) return false
  const pairs = match[1]?.split(",") ?? []
  const keys = new Set(pairs.map((pair) => pair.split("=")[0]))
  return keys.size === pairs.length && pairs.every((pair) => /^[^=]+=[^=]+$/.test(pair))
}

/** The properties a block state names, such as `{ powered: "false" }`. */
export function propertiesOf(state: string | undefined): Record<string, string> {
  const pairs = state ? /\[(.*)\]$/.exec(state)?.[1]?.split(",") : undefined
  return Object.fromEntries(pairs?.map((pair) => pair.split("=") as [string, string]) ?? [])
}

// Range

/** Whether the simulator refuses a position. False while the file has no readable range. */
export function isOutside(config: Config, position: Pos): boolean {
  const { min, max } = table(config.bounds)
  if (!isPosition(min) || !isPosition(max)) return false
  return position.some((value, axis) => value < min[axis]! || value > max[axis]!)
}

export interface Range {
  min: Pos
  max: Pos
}

/** The range between two corners given in any order. */
export function rangeBetween([ax, ay, az]: Pos, [bx, by, bz]: Pos): Range {
  return {
    min: [Math.min(ax, bx), Math.min(ay, by), Math.min(az, bz)],
    max: [Math.max(ax, bx), Math.max(ay, by), Math.max(az, bz)],
  }
}

export const COORDINATE: Limits = { min: -(2 ** 31), max: 2 ** 31 - 1 }
export const NO_OFFSET: Pos = [0, 0, 0]

/** The position a reader typed, once all three numbers are there. */
export function readPosition(texts: readonly string[]): Pos | undefined {
  const position = texts.map((text) => readWhole(text, COORDINATE))
  return isPosition(position) ? position : undefined
}

/** Why the simulator refuses a range moved by `offset`. */
export function rangeProblem(
  { min, max }: Range,
  offset: Pos,
): "height" | "border" | "size" | undefined {
  const low = min.map((value, axis) => value + offset[axis]!)
  const high = max.map((value, axis) => value + offset[axis]!)
  if (low[1]! < -64 || high[1]! >= 320) return "height"
  if ([0, 2].some((axis) => low[axis]! < -30_000_000 || high[axis]! >= 30_000_000)) return "border"
  const volume = max.reduce((size, value, axis) => size * (value - min[axis]! + 1), 1)
  return volume > 1_048_576 ? "size" : undefined
}

/** Writes only what differs, so an untouched part of the file stays as it is. */
export function writeRange(draft: Config, { min, max }: Range, offset: Pos): void {
  const bounds = group(draft, "bounds")
  if (!sameJson(bounds.min, min)) bounds.min = min
  if (!sameJson(bounds.max, max)) bounds.max = max
  const { placementOffset = NO_OFFSET } = draft
  if (sameJson(placementOffset, offset)) return
  if (offset.some(Boolean)) draft.placementOffset = offset
  else delete draft.placementOffset
}
