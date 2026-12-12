import type { EventId, LocalOrigin, Phase, Pos, TraceEvent, TraceEventBody } from "../wire"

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
  readonly kind: TraceEventBody["kind"] | null
  /** Resolved links from the open begin, repeated on its end when recording. */
  readonly links?: Links
}

/**
 * Appends trace events for the current frame. Synchronous children inherit `parent` and
 * `sourcePos` from the innermost open context; deferred updater work passes explicit links.
 */
export class Recorder {
  private currentTick = 0
  private seq = 0
  phase: Phase = "between_ticks"
  private events: TraceEvent[] = []
  private readonly stack: Context[] = []

  constructor(public trace: boolean) {}

  get tick(): number {
    return this.currentTick
  }

  set tick(tick: number) {
    if (this.currentTick === tick) return
    this.currentTick = tick
    this.seq = 0
  }

  restoreNextId([tick, seq]: EventId): void {
    this.currentTick = tick
    this.seq = seq
  }

  emit(body: TraceEventBody, links?: Links): EventId {
    const id: EventId = [this.tick, this.seq++]
    if (this.trace) this.append(id, body, links)
    return id
  }

  /** Position of the innermost open context: where the running callback lives. */
  peekPos(): Pos | null {
    return this.stack.at(-1)?.pos ?? null
  }

  /** The ID the next appended event will get; `update.enqueue` references itself. */
  nextId(): EventId {
    return [this.tick, this.seq]
  }

  begin(body: TraceEventBody, links?: Links): EventId {
    const id: EventId = [this.tick, this.seq++]
    const resolved = this.trace ? this.append(id, body, links) : undefined
    this.stack.push({ id, pos: links?.targetPos ?? null, kind: body.kind, links: resolved })
    return id
  }

  end(body: TraceEventBody): EventId {
    const open = this.stack.pop()
    if (!open?.kind) throw new Error("end without an open begin")
    return this.emit(body, open.links)
  }

  /** Runs `fn` with `id` as the parent of synchronous children, without emitting an event. */
  within<T>(id: EventId, pos: Pos | null, fn: () => T): T {
    this.stack.push({ id, pos, kind: null })
    try {
      return fn()
    } finally {
      this.stack.pop()
    }
  }

  /** The innermost open context of the given begin kind, e.g. the running block event. */
  innermost(kind: TraceEventBody["kind"]): EventId | null {
    for (let i = this.stack.length - 1; i >= 0; i--) {
      const context = this.stack[i]!
      if (context.kind === kind) return context.id
    }
    return null
  }

  take(): TraceEvent[] {
    if (this.stack.length > 0) throw new Error("frame committed with open contexts")
    const events = this.events
    this.events = []
    return events
  }

  private append([tick, seq]: EventId, body: TraceEventBody, links: Links = {}): TraceEvent {
    const top = this.stack.at(-1)
    const event = {
      tick,
      seq,
      phase: this.phase,
      parent: links.parent !== undefined ? links.parent : (top?.id ?? null),
      updateEntryId: links.updateEntryId ?? null,
      fromEventId: links.fromEventId ?? null,
      sourcePos: links.sourcePos !== undefined ? links.sourcePos : (top?.pos ?? null),
      targetPos: links.targetPos ?? null,
      ...body,
    } as TraceEvent
    this.events.push(event)
    return event
  }
}
