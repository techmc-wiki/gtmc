import { SimError } from "../errors"
import {
  AIR,
  type BlockType,
  type Ruleset,
  type RuleWorld,
  type StateId,
  type StateTable,
} from "../rules/registry"
import {
  type ActionType,
  type BlockEventKey,
  type Cell,
  type Change,
  comparePos,
  type CoreFrame,
  type Dir,
  type DoorHalf,
  type Effect,
  type EventId,
  type LocalOrigin,
  type NcCallSite,
  type Pos,
  type Priority,
  type Scheduled,
  type TraceEvent,
} from "../wire"
import { NC_ORDER, offset, OPPOSITE, PP_ORDER } from "./geometry"
import { Recorder } from "./recorder"
import { ScheduledQueue, type ScheduledTick } from "./scheduler"

/** `Block` flag bits. */
export const NOTIFY_NEIGHBORS = 1
export const NOTIFY_LISTENERS = 2
export const NOTIFY_ALL = 3
export const FORCE_STATE = 16
export const SKIP_DROPS = 32
export const MOVED = 64

/** `World#setBlockState` default PP depth. */
const DEFAULT_UPDATE_DEPTH = 512
/** `WorldTickScheduler#tick` batch size per scheduler per tick. */
const TICK_BATCH = 65_536
/** `max-chained-neighbor-updates` default. */
const VANILLA_CHAIN_LIMIT = 1_000_000
/** Build fallback: work items per frame, mainly to stop runaway block events or updates. */
export const FRAME_WORK_LIMIT = 32_768

export interface SimContext {
  readonly ruleset: Ruleset
  readonly states: StateTable
  readonly bounds: { readonly min: Pos; readonly max: Pos }
  readonly placementOffset: Pos
}

export interface ActionInput {
  readonly id: string
  readonly type: ActionType
  readonly at: Pos
  readonly half?: DoorHalf
}

export interface Frame {
  readonly core: CoreFrame
  readonly events: TraceEvent[]
}

export interface Checkpoint {
  readonly bytes: Uint8Array
  readonly text: string
}

interface BlockEvent {
  readonly cell: number
  readonly type: BlockType
  readonly eventType: number
  readonly data: number
  readonly origin: LocalOrigin
}

interface EntryMeta {
  /** The entry's own `update.enqueue`. */
  readonly id: EventId
  /** The `nc.call` / `pp.call` this entry belongs to; parent of its dispatches and responses. */
  readonly call: EventId
  readonly sourcePos: Pos | null
}
type Entry = EntryMeta &
  (
    | {
        kind: "six"
        core: Pos
        source: BlockType
        except: Dir | null
        cursor: number
        callSite: NcCallSite
      }
    | { kind: "simple"; target: Pos; source: BlockType; neighbor: Pos; callSite: NcCallSite }
    | {
        kind: "replace"
        target: Pos
        /** Set for the six-way `updateNeighbors` group, `null` for a single request. */
        core: Pos | null
        neighbor: Pos
        neighborState: StateId
        fromCore: Dir | null
        callback: Dir
        flags: number
        depth: number
      }
  )

/** Behavior data a cell carries beyond its block state. */
export type CellData = null | ["comparator", number]

/** Canonical state record (§9 of the engine spec); the single source for hashing and restore. */
export interface CheckpointRecord {
  domainTag: "litematica-state-v1"
  canonicalizationVersion: 1
  clockProfile: "relative-v1"
  ruleset: string
  bounds: { min: Pos; max: Pos }
  placementOffset: Pos
  gameTime: 0
  cells: [Pos, string, CellData][]
  blockTicks: [Pos, string, number, Priority, number][]
  nextSubTickOrder: number
  blockEvents: [Pos, string, number, number][]
  tickerActive: Pos[]
  tickerPending: Pos[]
  burnout: [Pos, number][]
}

/**
 * The one live world: grid, scheduled ticks, block events and the chained neighbor updater
 * for a single always-loaded logical chunk. Time is local: a restored world starts at 0.
 */
export class World implements RuleWorld {
  readonly states: StateTable
  private readonly min: Pos
  private readonly size: Pos
  private readonly grid: Uint32Array
  private gameTime = 0
  private nextSubTickOrder = 0
  private readonly ticks: ScheduledQueue
  private ready: ScheduledTick[] = []
  private blockEvents: BlockEvent[] = []
  private readonly blockEventKeys = new Set<string>()
  private readonly updater = {
    queue: [] as Entry[],
    pending: [] as Entry[],
    depth: 0,
    current: null as { entry: Entry; dir: Dir | null } | null,
  }
  private readonly rec = new Recorder()
  private readonly touched = new Map<number, StateId>()
  private effects: Effect[] = []
  private work = 0
  /** Comparator `OutputSignal`, kept while the cell stays a comparator; absent reads as 0. */
  private readonly outputs = new Map<number, number>()
  /** `RedstoneTorchBlock.BURNOUT_MAP` for this world, oldest first. */
  private burnouts: { pos: Pos; time: number }[] = []

  constructor(readonly ctx: SimContext) {
    this.states = ctx.states
    this.min = ctx.bounds.min
    this.size = ctx.bounds.max.map((c, a) => c - this.min[a]! + 1) as Pos
    this.grid = new Uint32Array(this.size[0] * this.size[1] * this.size[2])
    this.ticks = new ScheduledQueue(ctx.ruleset.typeCount)
  }

  // ---- coordinates ----

  cellOf(p: Pos): number {
    const x = p[0] - this.min[0]
    const y = p[1] - this.min[1]
    const z = p[2] - this.min[2]
    const [sx, sy, sz] = this.size
    if (x < 0 || y < 0 || z < 0 || x >= sx || y >= sy || z >= sz) return -1
    return (y * sz + z) * sx + x
  }

  posOf(cell: number): Pos {
    const [sx, , sz] = this.size
    const x = cell % sx
    const z = Math.floor(cell / sx) % sz
    const y = Math.floor(cell / (sx * sz))
    return [x + this.min[0], y + this.min[1], z + this.min[2]]
  }

  /** The virtual floor: one layer under the domain, horizontally inside it. */
  private isFloor(p: Pos): boolean {
    return (
      p[1] === this.min[1] - 1 &&
      p[0] >= this.min[0] &&
      p[0] < this.min[0] + this.size[0] &&
      p[2] >= this.min[2] &&
      p[2] < this.min[2] + this.size[2]
    )
  }

  // ---- RuleWorld: reads ----

  getState(p: Pos): StateId {
    const cell = this.cellOf(p)
    return cell < 0 ? AIR : this.grid[cell]!
  }

  isSideSolidFullSquare(p: Pos, face: Dir): boolean {
    if (this.isFloor(p)) return face === "up"
    return this.states.typeOf(this.getState(p)).material.fullSquare
  }

  /** Cold import only: places a state without any lifecycle, notification or record. */
  place(p: Pos, state: StateId) {
    this.grid[this.cellOf(p)] = state
  }

  /** Cold import only: the comparator `OutputSignal` read from the blueprint's block entity. */
  placeComparatorOutput(p: Pos, value: number) {
    this.outputs.set(this.cellOf(p), value)
  }

  hasPlacedData(p: Pos): boolean {
    return this.outputs.has(this.cellOf(p))
  }

  // ---- RuleWorld: writes ----

  setBlockState(
    p: Pos,
    state: StateId,
    flags: number,
    maxUpdateDepth = DEFAULT_UPDATE_DEPTH,
  ): boolean {
    const cell = this.cellOf(p)
    if (cell < 0) {
      throw new SimError("E_SIMULATION_OUTSIDE_WRITE", "write outside the simulation domain", {
        pos: p,
        tick: this.rec.tick,
        phase: this.rec.phase,
      })
    }
    const old = this.grid[cell]!
    if (old === state) return false
    if (!this.touched.has(cell)) this.touched.set(cell, old)
    this.grid[cell] = state
    this.rec.emit(
      { kind: "world.write", before: this.cell(old), after: this.cell(state), flags },
      { targetPos: p },
    )

    const oldType = this.states.typeOf(old)
    const newType = this.states.typeOf(state)
    const moved = (flags & MOVED) !== 0
    oldType.behavior.onStateReplaced?.(this, p, old, state, moved)
    // The block entity goes with its block type; a new comparator starts at output 0.
    if (oldType !== newType) this.outputs.delete(cell)
    if (this.states.typeOf(this.grid[cell]!) !== newType) return false
    newType.behavior.onBlockAdded?.(this, p, state, old, moved)
    if (this.grid[cell] !== state) return true

    if (flags & NOTIFY_NEIGHBORS) this.ncSixWay(p, oldType, null, "set_block_state")
    if ((flags & FORCE_STATE) === 0) {
      if (maxUpdateDepth <= 0) {
        throw new SimError("E_VANILLA_UPDATE_LIMIT", "vanilla PP depth limit suppressed updates", {
          pos: p,
          tick: this.rec.tick,
        })
      }
      const f = flags & ~(NOTIFY_NEIGHBORS | SKIP_DROPS)
      oldType.behavior.prepare?.(this, p, old, f, maxUpdateDepth - 1)
      this.ppQueued(p, state, f, maxUpdateDepth - 1)
      newType.behavior.prepare?.(this, p, state, f, maxUpdateDepth - 1)
    }
    return true
  }

  breakBlock(p: Pos, maxUpdateDepth: number): boolean {
    if (this.getState(p) === AIR) return false
    return this.setBlockState(p, AIR, NOTIFY_ALL, maxUpdateDepth)
  }

  /** `World#removeBlock`: replaces with air (no fluids exist). */
  removeBlock(p: Pos, moved: boolean): boolean {
    return this.setBlockState(p, AIR, NOTIFY_ALL | (moved ? MOVED : 0))
  }

  getComparatorOutput(p: Pos): number {
    return this.outputs.get(this.cellOf(p)) ?? 0
  }

  setComparatorOutput(p: Pos, value: number) {
    const cell = this.cellOf(p)
    const before = this.outputs.get(cell) ?? 0
    if (before === value) return
    this.outputs.set(cell, value)
    this.rec.emit({ kind: "world.comparatorOutput", before, after: value }, { targetPos: p })
  }

  /** Drops burnout entries older than 60 gt from the front, as each torch tick does first. */
  pruneBurnouts() {
    let drop = 0
    while (drop < this.burnouts.length && this.gameTime - this.burnouts[drop]!.time > 60) drop++
    if (drop > 0) this.burnouts = this.burnouts.slice(drop)
  }

  /** `RedstoneTorchBlock#isBurnedOut`: eight recorded turn-offs at this position. */
  isBurnedOut(p: Pos, addNew: boolean): boolean {
    if (addNew) this.burnouts.push({ pos: p, time: this.gameTime })
    return this.burnouts.filter((b) => b.pos.join() === p.join()).length >= 8
  }

  logBurnout(p: Pos) {
    this.rec.emit({ kind: "torch.burnout" }, { targetPos: p })
  }

  // ---- RuleWorld: neighbor updates ----

  updateNeighborsAlways(core: Pos, sourceType: BlockType) {
    this.ncSixWay(core, sourceType, null, "other")
  }

  updateNeighborsExcept(core: Pos, sourceType: BlockType, except: Dir) {
    this.ncSixWay(core, sourceType, except, "other")
  }

  updateNeighbor(target: Pos, sourceType: BlockType, sourcePos: Pos) {
    this.spend()
    const call = this.rec.emit(
      {
        kind: "nc.call",
        sourceBlock: sourceType.id,
        updateCore: null,
        neighborPos: sourcePos,
        callSite: "other",
        except: null,
      },
      { targetPos: target },
    )
    this.enqueue(
      call,
      { entryKind: "SimpleEntry", updateCore: null, targets: [target] },
      (meta) => ({
        ...meta,
        kind: "simple",
        callSite: "other",
        target,
        source: sourceType,
        neighbor: sourcePos,
      }),
    )
  }

  private ncSixWay(core: Pos, source: BlockType, except: Dir | null, callSite: NcCallSite) {
    this.spend()
    const call = this.rec.emit({
      kind: "nc.call",
      sourceBlock: source.id,
      updateCore: core,
      neighborPos: core,
      callSite,
      except,
    })
    const targets = NC_ORDER.filter((d) => d !== except).map((d) => offset(core, d))
    this.enqueue(call, { entryKind: "SixWayEntry", updateCore: core, targets }, (meta) => ({
      ...meta,
      kind: "six",
      core,
      source,
      except,
      cursor: NC_ORDER[0] === except ? 1 : 0,
      callSite,
    }))
  }

  /** `AbstractBlockState#updateNeighbors`: six queued `replaceWithStateForNeighborUpdate` calls. */
  private ppQueued(core: Pos, sourceState: StateId, flags: number, depth: number) {
    for (const dir of PP_ORDER) {
      this.ppEnqueue(offset(core, dir), core, core, sourceState, dir, OPPOSITE[dir], flags, depth)
    }
  }

  /** `World#replaceWithStateForNeighborUpdate`: one queued PP to `target`, from `neighborPos`. */
  replaceWithStateForNeighborUpdate(
    direction: Dir,
    neighborState: StateId,
    target: Pos,
    neighborPos: Pos,
    flags: number,
    depth: number,
  ) {
    this.ppEnqueue(target, null, neighborPos, neighborState, null, direction, flags, depth)
  }

  private ppEnqueue(
    target: Pos,
    core: Pos | null,
    neighbor: Pos,
    neighborState: StateId,
    fromCore: Dir | null,
    callback: Dir,
    flags: number,
    depth: number,
  ) {
    const stateName = this.states.get(neighborState).name
    this.spend()
    const call = this.rec.emit(
      {
        kind: "pp.call",
        mode: "queued",
        updateCore: core,
        neighborPos: neighbor,
        neighborState: stateName,
        directionFromCore: fromCore,
        callbackDirection: callback,
        flags,
        updateDepth: depth,
      },
      { targetPos: target },
    )
    this.enqueue(
      call,
      {
        entryKind: "StateReplacementEntry",
        updateCore: core,
        targets: [target],
        neighborState: stateName,
      },
      (meta) => ({
        ...meta,
        kind: "replace",
        target,
        core,
        neighbor,
        neighborState,
        fromCore,
        callback,
        flags,
        depth,
      }),
    )
  }

  /** `ChainRestrictedNeighborUpdater#enqueue`: nested requests wait in `pending` until the callback returns. */
  private enqueue(
    call: EventId,
    registration: {
      entryKind: "SixWayEntry" | "SimpleEntry" | "StateReplacementEntry"
      updateCore: Pos | null
      targets: Pos[]
      neighborState?: string
    },
    make: (meta: EntryMeta) => Entry,
  ) {
    const u = this.updater
    if (u.depth >= VANILLA_CHAIN_LIMIT) {
      throw new SimError(
        "E_VANILLA_UPDATE_LIMIT",
        "vanilla chained neighbor update limit reached",
        {
          tick: this.rec.tick,
          limit: VANILLA_CHAIN_LIMIT,
        },
      )
    }
    const id = this.rec.nextId()
    this.rec.emit(
      {
        kind: "update.enqueue",
        ...registration,
        parentEntryId: u.current?.entry.id ?? null,
        directionFrame: u.current?.entry.kind === "six" ? u.current.dir : null,
      },
      {
        parent: call,
        updateEntryId: id,
        targetPos: registration.entryKind === "SixWayEntry" ? null : registration.targets[0]!,
      },
    )
    const entry = make({ id, call, sourcePos: this.contextPos() })
    const nested = u.depth > 0
    u.depth++
    if (nested) {
      u.pending.push(entry)
      return
    }
    u.queue.push(entry)
    try {
      while (u.queue.length > 0 || u.pending.length > 0) {
        for (let i = u.pending.length - 1; i >= 0; i--) u.queue.push(u.pending[i]!)
        u.pending.length = 0
        const top = u.queue.at(-1)!
        while (u.pending.length === 0) {
          if (!this.runEntry(top)) {
            u.queue.pop()
            break
          }
        }
      }
    } finally {
      u.queue.length = 0
      u.pending.length = 0
      u.depth = 0
      u.current = null
    }
  }

  private contextPos(): Pos | null {
    return this.rec.peekPos()
  }

  /** Runs one step of an updater entry; returns whether it has more directions to run. */
  private runEntry(entry: Entry): boolean {
    const links = { parent: entry.call, updateEntryId: entry.id, sourcePos: entry.sourcePos }
    switch (entry.kind) {
      case "six": {
        const dir = NC_ORDER[entry.cursor++]!
        this.updater.current = { entry, dir }
        this.respondNc(entry, offset(entry.core, dir), entry.core, entry.core, dir, links)
        if (entry.cursor < NC_ORDER.length && NC_ORDER[entry.cursor] === entry.except) {
          entry.cursor++
        }
        this.updater.current = null
        return entry.cursor < NC_ORDER.length
      }
      case "simple":
        this.updater.current = { entry, dir: null }
        this.respondNc(entry, entry.target, null, entry.neighbor, null, links)
        this.updater.current = null
        return false
      case "replace": {
        this.updater.current = { entry, dir: null }
        this.respondPp(entry, links)
        this.updater.current = null
        return false
      }
    }
  }

  private respondNc(
    entry: Extract<Entry, { kind: "six" | "simple" }>,
    target: Pos,
    core: Pos | null,
    neighbor: Pos,
    dir: Dir | null,
    links: { parent: EventId; updateEntryId: EventId; sourcePos: Pos | null },
  ) {
    this.spend()
    const source = entry.source
    const fields = {
      sourceBlock: source.id,
      updateCore: core,
      neighborPos: neighbor,
      callSite: entry.callSite,
      directionFromCore: dir,
    }
    const at = { ...links, targetPos: target }
    if (this.cellOf(target) < 0) {
      this.rec.emit({ kind: "nc.drop", ...fields, reason: "outside_simulation" }, at)
      return
    }
    this.rec.emit({ kind: "nc.dispatch", ...fields }, at)
    const state = this.getState(target)
    this.rec.begin({ kind: "nc.respond.begin", ...fields, state: this.states.get(state).name }, at)
    this.states
      .typeOf(state)
      .behavior.neighborUpdate?.(this, target, state, source, neighbor, false)
    this.rec.end({ kind: "nc.respond.end", ...fields })
  }

  private respondPp(
    entry: Extract<Entry, { kind: "replace" }>,
    links: { parent: EventId; updateEntryId: EventId; sourcePos: Pos | null },
  ) {
    this.spend()
    const fields = {
      mode: "queued" as const,
      updateCore: entry.core,
      neighborPos: entry.neighbor,
      neighborState: this.states.get(entry.neighborState).name,
      directionFromCore: entry.fromCore,
      callbackDirection: entry.callback,
      flags: entry.flags,
      updateDepth: entry.depth,
    }
    const at = { ...links, targetPos: entry.target }
    if (this.cellOf(entry.target) < 0) {
      this.rec.emit({ kind: "pp.drop", ...fields, reason: "outside_simulation" }, at)
      return
    }
    const state = this.getState(entry.target)
    this.rec.begin({ kind: "pp.respond.begin", ...fields, state: this.states.get(state).name }, at)
    const next =
      this.states
        .typeOf(state)
        .behavior.getStateForNeighborUpdate?.(
          this,
          entry.target,
          state,
          entry.callback,
          entry.neighborState,
          entry.neighbor,
        ) ?? state
    this.rec.end({ kind: "pp.respond.end", ...fields, returned: this.states.get(next).name })
    // `Block.replace`: the resulting write belongs to the PP call.
    this.rec.within(entry.call, entry.target, () => {
      if (next === state) return
      if (next === AIR) this.breakBlock(entry.target, entry.depth)
      else this.setBlockState(entry.target, next, entry.flags & ~SKIP_DROPS, entry.depth)
    })
  }

  // ---- RuleWorld: scheduled ticks ----

  scheduleBlockTick(p: Pos, type: BlockType, delay: number, priority: Priority = 0) {
    this.spend()
    const item: Scheduled = {
      pos: p,
      block: type.id,
      triggerTick: this.gameTime + delay,
      priority,
      subTickOrder: this.nextSubTickOrder++,
    }
    const cell = this.cellOf(p)
    if (cell < 0) {
      this.rec.emit(
        { kind: "scheduled.reject", item, delay, reason: "outside_simulation" },
        { targetPos: p },
      )
      return
    }
    const existing = this.ticks.waitingItem(cell, type.index)
    if (existing) {
      this.rec.emit(
        { kind: "scheduled.duplicate", item, delay },
        { targetPos: p, fromEventId: existing.origin },
      )
      return
    }
    const origin = this.rec.nextId()
    this.ticks.schedule({
      cell,
      type: type.index,
      triggerTick: item.triggerTick,
      priority,
      subTickOrder: item.subTickOrder,
      origin,
    })
    this.rec.emit({ kind: "scheduled.enqueue", item, delay }, { targetPos: p })
  }

  isQueued(p: Pos, type: BlockType): boolean {
    const cell = this.cellOf(p)
    return this.query(
      p,
      type,
      "isQueued",
      cell >= 0 && this.ticks.waitingItem(cell, type.index) !== undefined,
    )
  }

  isTicking(p: Pos, type: BlockType): boolean {
    const cell = this.cellOf(p)
    return this.query(
      p,
      type,
      "isTicking",
      cell >= 0 && this.ticks.readyKeys.has(this.ticks.key(cell, type.index)),
    )
  }

  private query(
    p: Pos,
    type: BlockType,
    query: "isQueued" | "isTicking",
    result: boolean,
  ): boolean {
    this.spend()
    this.rec.emit(
      { kind: "scheduled.query", key: { pos: p, block: type.id }, query, result },
      { targetPos: p },
    )
    return result
  }

  // ---- RuleWorld: block events and effects ----

  addBlockEvent(p: Pos, type: BlockType, eventType: number, data: number) {
    this.spend()
    const key: BlockEventKey = { pos: p, block: type.id, eventType, data }
    const cell = this.cellOf(p)
    if (cell < 0) {
      this.rec.emit(
        { kind: "blockEvent.reject", key, reason: "outside_simulation" },
        { targetPos: p },
      )
      return
    }
    const k = `${cell},${type.index},${eventType},${data}`
    if (this.blockEventKeys.has(k)) {
      const existing = this.blockEvents.find(
        (e) => `${e.cell},${e.type.index},${e.eventType},${e.data}` === k,
      )!
      this.rec.emit(
        { kind: "blockEvent.duplicate", key },
        { targetPos: p, fromEventId: existing.origin },
      )
      return
    }
    this.blockEventKeys.add(k)
    this.blockEvents.push({ cell, type, eventType, data, origin: this.rec.nextId() })
    this.rec.emit({ kind: "blockEvent.enqueue", key }, { targetPos: p })
  }

  emitNoteParticle(p: Pos, note: number) {
    const source = this.rec.innermost("blockEvent.execute.begin")
    if (!source) {
      throw new SimError("E_ENGINE_FAULT", "note particle outside a block event callback")
    }
    this.effects.push({ type: "noteParticle", pos: p, note, sourceEventId: source })
  }

  // ---- advancing ----

  /** Frame 0 of a track: at most one author action between ticks. */
  entry(action: ActionInput | null): Frame {
    this.rec.tick = 0
    this.rec.phase = "between_ticks"
    if (action) {
      const state = this.getState(action.at)
      const type = this.states.typeOf(state)
      const head = { actionId: action.id, actionType: action.type, block: type.id }
      this.rec.begin(
        { kind: "action.begin", ...head, ...(action.half ? { half: action.half } : {}) },
        { parent: null, sourcePos: null, targetPos: action.at },
      )
      if (type.behavior.onUse?.(this, action.at, state) !== "CONSUME") {
        throw new SimError("E_ENGINE_FAULT", `validated action ${action.id} was not consumed`)
      }
      this.rec.end({ kind: "action.end", actionId: action.id, result: "CONSUME" })
    }
    return this.commit()
  }

  /** One full game tick: block ticks, block events, block entities. */
  step(): Frame {
    this.gameTime++
    this.rec.tick = this.gameTime
    this.runBlockTicks()
    this.rec.phase = "blockEvents"
    this.runBlockEvents()
    this.rec.phase = "blockEntities"
    return this.commit()
  }

  isQuiet(): boolean {
    return this.ticks.size === 0 && this.ready.length === 0 && this.blockEvents.length === 0
  }

  private runBlockTicks() {
    this.rec.phase = "blockTicks.collect"
    const now = this.gameTime
    while (this.ready.length < TICK_BATCH && (this.ticks.peek()?.triggerTick ?? Infinity) <= now) {
      this.spend()
      const item = this.ticks.pop()
      this.ready.push(item)
      this.rec.emit(
        { kind: "scheduled.dequeue", item: this.scheduled(item) },
        {
          parent: null,
          sourcePos: null,
          targetPos: this.posOf(item.cell),
          fromEventId: item.origin,
        },
      )
    }
    if (this.ready.length === TICK_BATCH && (this.ticks.peek()?.triggerTick ?? Infinity) <= now) {
      this.rec.emit(
        { kind: "scheduled.limit", completed: TICK_BATCH, limit: TICK_BATCH },
        { parent: null, sourcePos: null },
      )
    }
    this.rec.phase = "blockTicks.run"
    for (const item of this.ready) {
      this.ticks.readyKeys.delete(this.ticks.key(item.cell, item.type))
      const p = this.posOf(item.cell)
      const state = this.grid[item.cell]!
      const type = this.states.typeOf(state)
      const links = { parent: null, sourcePos: null, targetPos: p, fromEventId: item.origin }
      const wire = this.scheduled(item)
      if (type.index !== item.type) {
        this.rec.emit(
          {
            kind: "tile.skip",
            item: wire,
            reason: "type_mismatch",
            state: this.states.get(state).name,
          },
          links,
        )
        continue
      }
      this.rec.begin(
        { kind: "tile.execute.begin", item: wire, state: this.states.get(state).name },
        links,
      )
      type.behavior.scheduledTick?.(this, p, state)
      this.rec.end({ kind: "tile.execute.end", item: wire })
    }
    this.ready = []
  }

  private runBlockEvents() {
    let head = 0
    while (head < this.blockEvents.length) {
      this.spend()
      const event = this.blockEvents[head++]!
      this.blockEventKeys.delete(
        `${event.cell},${event.type.index},${event.eventType},${event.data}`,
      )
      const p = this.posOf(event.cell)
      const key: BlockEventKey = {
        pos: p,
        block: event.type.id,
        eventType: event.eventType,
        data: event.data,
      }
      const links = { parent: null, sourcePos: null, targetPos: p, fromEventId: event.origin }
      this.rec.emit({ kind: "blockEvent.dequeue", key }, links)
      const state = this.grid[event.cell]!
      const type = this.states.typeOf(state)
      const name = this.states.get(state).name
      if (type !== event.type) {
        this.rec.emit({ kind: "blockEvent.skip", key, reason: "type_mismatch", state: name }, links)
        continue
      }
      this.rec.begin({ kind: "blockEvent.execute.begin", key, state: name }, links)
      const handled =
        type.behavior.onSyncedBlockEvent?.(this, p, state, event.eventType, event.data) ?? false
      this.rec.end({ kind: "blockEvent.execute.end", key, handled })
    }
    this.blockEvents = []
  }

  private commit(): Frame {
    const delta: Change[] = []
    for (const [cell, before] of this.touched) {
      const now = this.grid[cell]!
      if (now !== before) delta.push({ pos: this.posOf(cell), ...this.cell(now) })
    }
    delta.sort((a, b) => comparePos(a.pos, b.pos))
    const frame: Frame = { core: { delta, effects: this.effects }, events: this.rec.take() }
    this.touched.clear()
    this.effects = []
    this.work = 0
    return frame
  }

  private spend() {
    if (++this.work > FRAME_WORK_LIMIT) {
      throw new SimError("E_TICK_WORK_LIMIT", "too much work in one frame", {
        tick: this.rec.tick,
        phase: this.rec.phase,
        completed: FRAME_WORK_LIMIT,
        limit: FRAME_WORK_LIMIT,
      })
    }
  }

  private cell(state: StateId): Cell {
    return { state: state === AIR ? null : this.states.get(state).name }
  }

  private scheduled(item: ScheduledTick): Scheduled {
    return {
      pos: this.posOf(item.cell),
      block: this.ctx.ruleset.typeAt(item.type).id,
      triggerTick: item.triggerTick,
      priority: item.priority,
      subTickOrder: item.subTickOrder,
    }
  }

  // ---- snapshots and checkpoints ----

  /** Non-air cells in `(x, y, z)` order: the display projection. */
  displayCells(): Change[] {
    const cells: Change[] = []
    for (let cell = 0; cell < this.grid.length; cell++) {
      const state = this.grid[cell]!
      if (state !== AIR) cells.push({ pos: this.posOf(cell), ...this.cell(state) })
    }
    return cells.toSorted((a, b) => comparePos(a.pos, b.pos))
  }

  /** Only valid between ticks, when no callback or updater drain is running. */
  record(): CheckpointRecord {
    const t = this.gameTime
    return {
      domainTag: "litematica-state-v1",
      canonicalizationVersion: 1,
      clockProfile: "relative-v1",
      ruleset: this.ctx.ruleset.fingerprint,
      bounds: { min: this.ctx.bounds.min, max: this.ctx.bounds.max },
      placementOffset: this.ctx.placementOffset,
      gameTime: 0,
      cells: this.displayCells().map((c) => {
        const cell = this.cellOf(c.pos)
        const comparator = this.states.typeOf(this.grid[cell]!).blockEntity === "comparator"
        return [c.pos, c.state!, comparator ? ["comparator", this.outputs.get(cell) ?? 0] : null]
      }),
      // Renumbering keeps relative order; new requests still sort after every stored one.
      blockTicks: this.ticks.sorted().map((item, i) => {
        const s = this.scheduled(item)
        return [s.pos, s.block, s.triggerTick - t, s.priority, i]
      }),
      nextSubTickOrder: this.ticks.size,
      blockEvents: this.blockEvents.map((e) => [
        this.posOf(e.cell),
        e.type.id,
        e.eventType,
        e.data,
      ]),
      tickerActive: [],
      tickerPending: [],
      // Entries already past the window can never be read again; boundary age 60 is kept.
      burnout: this.burnouts.filter((b) => t - b.time <= 60).map((b) => [b.pos, b.time - t]),
    }
  }

  static restore(ctx: SimContext, record: CheckpointRecord): World {
    const w = new World(ctx)
    for (const [p, name, data] of record.cells) {
      w.grid[w.cellOf(p)] = ctx.states.parse(name)
      if (data) w.outputs.set(w.cellOf(p), data[1])
    }
    for (const [p, block, triggerTick, priority, subTickOrder] of record.blockTicks) {
      const type = ctx.ruleset.type(block)!
      w.ticks.schedule({
        cell: w.cellOf(p),
        type: type.index,
        triggerTick,
        priority,
        subTickOrder,
        origin: { origin: "checkpoint" },
      })
    }
    w.nextSubTickOrder = record.nextSubTickOrder
    for (const [p, block, eventType, data] of record.blockEvents) {
      const type = ctx.ruleset.type(block)!
      const cell = w.cellOf(p)
      w.blockEventKeys.add(`${cell},${type.index},${eventType},${data}`)
      w.blockEvents.push({ cell, type, eventType, data, origin: { origin: "checkpoint" } })
    }
    w.burnouts = record.burnout.map(([pos, time]) => ({ pos, time }))
    if (record.tickerActive.length || record.tickerPending.length) {
      throw new SimError("E_ENGINE_FAULT", "checkpoint holds state this engine cannot restore")
    }
    return w
  }
}
