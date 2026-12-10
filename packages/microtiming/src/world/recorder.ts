import type {
  EventBase,
  EventId,
  LocalOrigin,
  Phase,
  Pos,
  TraceEvent,
  TraceEventBody,
} from "../wire"

export interface Links {
  /** Defaults to the innermost open context. */
  parent?: EventId | null
  updateEntryId?: EventId | null
  fromEventId?: LocalOrigin | null
  /** Defaults to the position of the innermost open context. */
  sourcePos?: Pos | null
  targetPos?: Pos | null
}

interface Context {
  readonly id: EventId
  readonly pos: Pos | null
  /** Base fields of the open `*.begin`, repeated on its `*.end`; `null` for pseudo contexts. */
  readonly begin: EventBase | null
}

/**
 * Appends trace events for the current frame. Synchronous children inherit `parent` and
 * `sourcePos` from the innermost open context; deferred updater work passes explicit links.
 */
export class Recorder {
  tick = 0
  phase: Phase = "between_ticks"
  private events: TraceEvent[] = []
  private readonly stack: Context[] = []

  emit(body: TraceEventBody, links: Links = {}): EventId {
    return this.append(body, links).id
  }

  /** Position of the innermost open context: where the running callback lives. */
  peekPos(): Pos | null {
    return this.stack.at(-1)?.pos ?? null
  }

  /** The ID the next appended event will get; `update.enqueue` references itself. */
  nextId(): EventId {
    return [this.tick, this.events.length]
  }

  begin(body: TraceEventBody, links: Links = {}): EventId {
    const { id, base } = this.append(body, links)
    this.stack.push({ id, pos: base.targetPos, begin: base })
    return id
  }

  end(body: TraceEventBody): EventId {
    const open = this.stack.pop()
    if (!open?.begin) throw new Error("end without an open begin")
    const { tick: _t, seq: _s, phase: _p, ...links } = open.begin
    return this.append(body, links).id
  }

  /** Runs `fn` with `id` as the parent of synchronous children, without emitting an event. */
  within<T>(id: EventId, pos: Pos | null, fn: () => T): T {
    this.stack.push({ id, pos, begin: null })
    try {
      return fn()
    } finally {
      this.stack.pop()
    }
  }

  /** The innermost open context of the given begin kind, e.g. the running block event. */
  innermost(kind: TraceEventBody["kind"]): EventId | null {
    for (let i = this.stack.length - 1; i >= 0; i--) {
      if (this.events[this.stack[i]!.id[1]]?.kind === kind && this.stack[i]!.id[0] === this.tick) {
        return this.stack[i]!.id
      }
    }
    return null
  }

  take(): TraceEvent[] {
    if (this.stack.length > 0) throw new Error("frame committed with open contexts")
    const events = this.events
    this.events = []
    return events
  }

  discard() {
    this.events = []
    this.stack.length = 0
  }

  private append(body: TraceEventBody, links: Links): { id: EventId; base: EventBase } {
    const top = this.stack.at(-1)
    const id: EventId = [this.tick, this.events.length]
    const base: EventBase = {
      tick: this.tick,
      seq: this.events.length,
      phase: this.phase,
      parent: links.parent !== undefined ? links.parent : (top?.id ?? null),
      updateEntryId: links.updateEntryId ?? null,
      fromEventId: links.fromEventId ?? null,
      sourcePos: links.sourcePos !== undefined ? links.sourcePos : (top?.pos ?? null),
      targetPos: links.targetPos ?? null,
    }
    this.events.push({ ...base, ...body } as TraceEvent)
    return { id, base }
  }
}
