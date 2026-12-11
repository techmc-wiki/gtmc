import type {
  BlockIndexes,
  Core,
  Dir,
  Effect,
  EventId,
  Events,
  Phase,
  Pos,
  State,
  TraceEvent,
} from "./types"

export type TraceCoordinates = {
  /** Subtracts the simulation placement offset to report blueprint coordinates. */
  placementOffset?: Pos
  /** Added to blueprint coordinates when matching an in-game log. */
  worldOrigin?: Pos
}

export type TraceBuildOptions = TraceCoordinates & {
  /** The manifest's index table; prepares alternative labels for indexed text output. */
  blockIndexes?: Readonly<BlockIndexes>
}

export type TraceParticle = Effect & {
  kind: "noteParticle"
  tick: number
  seq: number
  phase: Phase
}
export type TraceBlock = { pos: Pos; type: string | null; index?: number }
export type TraceRow = {
  event: TraceEvent | TraceParticle
  label: string | null
  effective: boolean
  indexedLabel?: string
  block: TraceBlock | null
  depth: number
  closing?: TraceRow
  children: TraceRow[]
}
export type TraceFrame = {
  tick: number
  roots: TraceRow[]
  /** Sidecar order with each particle inserted immediately after its callback. */
  rows: TraceRow[]
}

export function formatTracePosition(
  pos: readonly [number, number, number],
  { placementOffset, worldOrigin }: TraceCoordinates = {},
) {
  const x = pos[0] - (placementOffset?.[0] ?? 0) + (worldOrigin?.[0] ?? 0)
  const y = pos[1] - (placementOffset?.[1] ?? 0) + (worldOrigin?.[1] ?? 0)
  const z = pos[2] - (placementOffset?.[2] ?? 0) + (worldOrigin?.[2] ?? 0)
  return `(${x},${y},${z})`
}

export function registryId(state: State): string {
  if (state === null) return "minecraft:air"
  const bracket = state.indexOf("[")
  return bracket < 0 ? state : state.slice(0, bracket)
}

export function traceBlockName(state: State): string {
  const id = registryId(state)
  return id
    .slice(id.indexOf(":") + 1)
    .replaceAll(/(^|[_./-])([a-z0-9])/g, (_, _prefix, c: string) => c.toUpperCase())
}

export function blockLabel(state: State, pos: Pos, coordinates?: TraceCoordinates): string {
  return `${traceBlockName(state)} ${formatTracePosition(pos, coordinates)}`
}

function observedState(e: TraceEvent): State | undefined {
  switch (e.kind) {
    case "action.begin":
      return e.block
    case "world.write":
      return e.before.state
    case "nc.respond.begin":
    case "tileTick.execute.begin":
    case "tileTick.skip":
    case "fluidTick.execute.begin":
    case "fluidTick.skip":
    case "blockEvent.execute.begin":
    case "blockEvent.skip":
    case "randomTick.begin":
      return e.state
    case "pp.respond.begin":
      return e.mode === "queued" ? e.state : undefined
    case "ticker.register":
      return "minecraft:moving_piston"
    case "ticker.execute.begin":
      return e.motion === null ? undefined : "minecraft:moving_piston"
    case "world.comparatorOutput":
      return "minecraft:comparator"
  }
}

function blockAt(e: TraceEvent): [Pos, State | undefined] | undefined {
  if (e.kind === "explosion.begin") return undefined
  if ("item" in e && e.item && "pos" in e.item) {
    return [e.item.pos, "fluid" in e.item ? observedState(e) : e.item.block]
  }
  if ("key" in e) return [e.key.pos, e.key.block]
  // The neighbor position is not necessarily occupied by the block type passed as the sender.
  if (e.kind === "nc.call") return [e.neighborPos, undefined]
  const pos =
    e.kind === "transfer.begin" && e.mode === "pull"
      ? e.sourcePos
      : (e.targetPos ?? (e.kind === "update.enqueue" ? e.updateCore : e.sourcePos))
  if (!pos) return undefined
  const state =
    e.kind === "world.write"
      ? (e.after.state ?? e.before.state)
      : e.kind === "pp.respond.begin" || e.kind === "bot.use.begin"
        ? e.state
        : observedState(e)
  return [pos, state]
}

function directlyEffective(e: TraceRow["event"], begin: TraceRow | undefined): boolean {
  switch (e.kind) {
    case "world.write":
    case "tileTick.enqueue":
    case "fluidTick.enqueue":
    case "tileTick.cut":
    case "blockEvent.enqueue":
    case "ticker.register":
    case "ticker.remove":
    case "torch.burnout":
    case "entity.spawn":
    case "entity.remove":
    case "entity.merge":
    case "explosion.begin":
    case "random.pick":
    case "random.sample":
    case "random.seed":
    case "counter.add":
    case "noteParticle":
      return true
    case "world.inventory":
      return (
        e.before?.id !== e.after?.id ||
        e.before?.count !== e.after?.count ||
        e.before?.tag !== e.after?.tag
      )
    case "world.comparatorOutput":
      return e.before !== e.after
    case "ticker.execute.end":
      return (
        begin?.event.kind === "ticker.execute.begin" &&
        e.motion !== null &&
        begin.event.motion !== null &&
        (e.motion.progress !== begin.event.motion.progress ||
          e.motion.lastProgress !== begin.event.motion.lastProgress)
      )
    default:
      return false
  }
}

/** Reconstructs decoded tracks. Deferred queue origins are references, not tree parents. */
export function buildTrace(
  core: Core,
  events: Events,
  { blockIndexes, ...coordinates }: TraceBuildOptions = {},
): TraceFrame[] {
  const logs = [events.entryFrame, ...events.frames]
  const states = new Map<string, State>()
  const [x, y, z] = coordinates.placementOffset ?? [0, 0, 0]
  const indexedLabels = blockIndexes
    ? new Map<string, { type: string; index: number }>()
    : undefined
  if (blockIndexes && indexedLabels) {
    for (const [type, positions] of Object.entries(blockIndexes)) {
      for (const [i, pos] of positions.entries()) {
        indexedLabels.set(pos.join(), { type, index: i + 1 })
      }
    }
  }
  // Seed labels from the first observed state at each position, then replay writes in order.
  for (const log of logs) {
    for (const e of log) {
      const state = observedState(e)
      if (e.targetPos && state !== undefined) {
        const key = e.targetPos.join()
        if (!states.has(key)) states.set(key, state)
      }
    }
  }

  const frames: TraceFrame[] = []
  for (const [tick, log] of logs.entries()) {
    const roots: TraceRow[] = []
    const rows: TraceRow[] = []
    frames.push({ tick, rows, roots })
    const effects = tick === 0 ? core.entryFrame.effects : core.frames[tick - 1].effects
    const eventTick = log[0]?.tick
    const particles = effects.length ? new Map<number, TraceParticle[]>() : undefined
    if (particles) {
      for (const [i, effect] of effects.entries()) {
        const [sourceTick, source] = effect.sourceEventId
        const sourceEvent = log.find((event) => event.tick === sourceTick && event.seq === source)
        if (!sourceEvent) {
          throw new Error(`note particle: source event ${sourceTick}:${source} is missing`)
        }
        const particle: TraceParticle = {
          ...effect,
          kind: "noteParticle",
          tick: sourceTick,
          seq: log.at(-1)!.seq + 1 + i,
          phase: sourceEvent.phase,
        }
        const list = particles.get(source)
        if (list) list.push(particle)
        else particles.set(source, [particle])
      }
    }
    // The log may start mid-tick, and particle rows have no recorded event ID.
    const eventRows = new Map<number, TraceRow>()
    const lookup = (id: EventId | null) =>
      id && id[0] === eventTick ? eventRows.get(id[1]) : undefined
    const owners = new Map<TraceRow, TraceRow>()
    const endings = new Map<TraceRow, TraceRow>()
    const stack: TraceRow[] = []
    let transferEffects: Set<TraceRow> | undefined
    const deliveries = new Map<TraceRow, Map<Dir | null, TraceRow>>()
    const queued = new Map<number, Extract<TraceEvent, { kind: "update.enqueue" }>>()
    for (const e of log) {
      if (e.kind === "update.enqueue" && e.parent?.[0] === eventTick) queued.set(e.parent[1], e)
    }

    function append(event: TraceRow["event"], owner: TraceRow | undefined, label: string | null) {
      const row: TraceRow = {
        event,
        label,
        block: null,
        effective: directlyEffective(event, undefined),
        depth: owner ? owner.depth + 1 : 0,
        children: [],
      }
      rows.push(row)
      if (event.kind !== "noteParticle") eventRows.set(event.seq, row)
      if (owner) {
        owners.set(row, owner)
        owner.children.push(row)
      } else roots.push(row)
      return row
    }

    for (const e of log) {
      const parent = lookup(e.parent)
      const entry = lookup(e.updateEntryId)
      let owner = parent
      if (e.kind.endsWith(".end")) {
        const begin = stack.pop()
        if (!begin) throw new Error(`Trace event ${e.kind} has no opening row`)
        const row: TraceRow = {
          event: e,
          label: begin.label,
          block: begin.block,
          indexedLabel: begin.indexedLabel,
          depth: begin.depth,
          effective: directlyEffective(e, begin),
          children: [],
        }
        rows.push(row)
        eventRows.set(e.seq, row)
        begin.closing = row
        endings.set(row, begin)
        const closingEffects = particles?.get(begin.event.seq)
        if (closingEffects) {
          for (const effect of closingEffects) {
            const { pos } = effect
            const particle = append(
              effect,
              begin,
              blockLabel("minecraft:note_block", pos, coordinates),
            )
            particle.indexedLabel = begin.indexedLabel
            particle.block = begin.block ?? { pos, type: "minecraft:note_block" }
          }
        }
        continue
      }
      const block = blockAt(e)
      let eventLabel: string | null = null
      let indexedLabel: string | undefined
      let displayBlock: TraceBlock | null = null
      if (block) {
        const [pos, state] = block
        const observed = state === undefined ? states.get(pos.join()) : state
        const indexed = indexedLabels?.get(`${pos[0] - x},${pos[1] - y},${pos[2] - z}`)
        const known =
          observed === undefined &&
          (e.kind === "transfer.begin" || (e.kind === "ticker.execute.begin" && e.motion === null))
            ? indexed?.type
            : observed
        if (known !== undefined) eventLabel = blockLabel(known, pos, coordinates)
        const type = known === undefined ? null : registryId(known)
        const match = indexed && (type === null || indexed.type === type) ? indexed : undefined
        displayBlock = { pos, type, index: match?.index }
        if (match) indexedLabel = `${traceBlockName(match.type)}#${match.index}`
        if (e.kind === "world.write") states.set(pos.join(), e.after.state)
      }

      if (e.kind === "nc.call" || e.kind === "pp.call") {
        const registration = queued.get(e.seq)
        const parentEntry = lookup(registration?.parentEntryId ?? null)
        const delivery =
          parentEntry && deliveries.get(parentEntry)?.get(registration?.directionFrame ?? null)
        // Preserve a more precise synchronous parent within the same delivery, if recorded.
        if (delivery) {
          let ancestor = owner
          while (ancestor && ancestor !== delivery) ancestor = owners.get(ancestor)
          if (!ancestor) owner = delivery
        }
      }
      if (e.kind === "nc.dispatch" || e.kind === "nc.respond.begin" || e.kind === "nc.drop") {
        if (entry) {
          const directions = deliveries.get(entry) ?? new Map<Dir | null, TraceRow>()
          if (!deliveries.has(entry)) deliveries.set(entry, directions)
          owner =
            e.kind === "nc.respond.begin" ? (directions.get(e.directionFromCore) ?? entry) : entry
          const row = append(e, owner, eventLabel)
          row.indexedLabel = indexedLabel
          row.block = displayBlock
          directions.set(e.directionFromCore, row)
          if (e.kind === "nc.respond.begin") stack.push(row)
          continue
        }
      }
      if (e.kind === "pp.respond.begin" || e.kind === "pp.drop") owner = entry ?? parent
      const inherited = e.kind === "update.enqueue" && e.entryKind === "SixWayEntry" && parent
      const label = inherited ? parent.label : eventLabel
      const row = append(e, owner, label)
      row.indexedLabel = inherited ? parent.indexedLabel : indexedLabel
      row.block = inherited ? parent.block : displayBlock
      if (e.kind === "transfer.begin") transferEffects ??= new Set()
      if (e.kind.endsWith(".begin")) stack.push(row)
    }

    // Effective rows carry their causal scope, except that transfer attempts can roll back slot writes.
    for (let i = rows.length - 1, row = rows[i]; row; row = rows[--i]) {
      const { event } = row
      if (event.kind === "transfer.begin") {
        const end = row.closing?.event
        row.effective =
          (end?.kind === "transfer.end" && end.moved !== null) || transferEffects?.has(row) === true
      }
      const owner = owners.get(row)
      if (
        owner &&
        transferEffects &&
        (event.kind === "world.write" ||
          event.kind === "entity.spawn" ||
          event.kind === "entity.remove" ||
          event.kind === "entity.merge" ||
          event.kind === "random.pick" ||
          event.kind === "random.sample" ||
          transferEffects.has(row))
      ) {
        transferEffects.add(owner)
      }
      if (!row.effective) continue
      if (owner) owner.effective = true
      const begin = endings.get(row)
      if (begin) begin.effective = true
    }
    for (const [end, begin] of endings) end.effective = begin.effective
  }
  return frames
}
