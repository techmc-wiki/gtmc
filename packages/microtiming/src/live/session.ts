import { SimError } from "../errors"
import type { Change, Pos, QueueSeed } from "../wire"
import { LIVE_CHECKPOINT_EVERY, LIVE_MAX_CHECKPOINTS } from "../wire/live"
import { actionTargetReason } from "../world/action"
import {
  type ActionInput,
  type CheckpointRecord,
  type Frame,
  type SimContext,
  World,
  type WorldTransient,
} from "../world/world"
import { TickRandomness } from "./random"
import { sampleRandomTicks } from "./random-ticks"

export interface LiveTick {
  tick: number
  click: Frame | null
  frame: Frame
}

interface LiveCheckpoint {
  tick: number
  record: CheckpointRecord
  transient: WorldTransient
}

export class LiveSession {
  private world: World
  private readonly randomness: TickRandomness
  private readonly cold: LiveCheckpoint
  private readonly checkpoints: LiveCheckpoint[]
  private readonly clicks = new Map<number, ActionInput>()
  private tick = 0
  private error: SimError | null = null
  private detail = false

  constructor(
    private readonly ctx: SimContext,
    cold: CheckpointRecord,
    private readonly seed: number,
  ) {
    this.randomness = new TickRandomness(seed)
    this.world = World.restore(ctx, cold, this.randomness, { trace: false })
    this.cold = { tick: 0, record: cold, transient: this.world.transient() }
    this.checkpoints = [this.cold]
  }

  get frontier(): number {
    return this.tick
  }

  get failure(): SimError | null {
    return this.error
  }

  /** The frontier is frozen and no click is queued: further ticks would change nothing. */
  get waiting(): boolean {
    return !this.clicks.has(this.tick + 1) && this.world.isFrozen()
  }

  window(): { oldest: number; newest: number } {
    return { oldest: this.checkpoints[0]!.tick, newest: this.tick }
  }

  frontierDetail(): { cells: Change[]; queueSeed: QueueSeed } | undefined {
    if (this.detail) return { cells: this.world.displayCells(), queueSeed: this.world.queueSeed(0) }
  }

  setDetail(on: boolean): void {
    this.detail = on
    this.world.setTrace(on)
  }

  click(action: ActionInput): void {
    let tick = this.tick + 1
    while (this.clicks.has(tick)) tick++
    this.clicks.set(tick, action)
  }

  advance(): LiveTick {
    if (this.error) throw this.error
    const tick = this.tick + 1
    let item: LiveTick
    try {
      item = advanceLive(this.world, this.randomness, tick, this.clicks.get(tick))
    } catch (error) {
      if (error instanceof SimError) this.error = error
      throw error
    }
    this.tick = tick
    if (tick % LIVE_CHECKPOINT_EVERY === 0) {
      this.checkpoints.push({
        tick,
        record: this.world.record(),
        transient: this.world.transient(),
      })
      if (this.checkpoints.length > LIVE_MAX_CHECKPOINTS) {
        this.checkpoints.shift()
        const oldest = this.checkpoints[0]!.tick
        for (const logged of this.clicks.keys()) {
          if (logged >= oldest) break
          this.clicks.delete(logged)
        }
      }
    }
    return item
  }

  /** Replay inclusive ticks with `oldest < from <= to <= newest`. */
  replay(
    from: number,
    to: number,
    detail: boolean,
    seed?: (queues: QueueSeed) => void,
  ): LiveTick[] {
    const items: LiveTick[] = []
    const randomness = new TickRandomness(this.seed)
    const world = this.worldAt(from - 1, randomness, detail)
    seed?.(world.queueSeed(0))
    for (let tick = from; tick <= to; tick++) {
      items.push(advanceLive(world, randomness, tick, this.clicks.get(tick)))
    }
    return items
  }

  /** Display cells for `oldest <= tick <= newest`. */
  snapshot(tick: number): Change[] {
    return this.worldAt(tick, new TickRandomness(this.seed), false).displayCells()
  }

  rewind(tick: number): Change[] {
    this.world = this.worldAt(tick, this.randomness, this.detail)
    this.tick = tick
    this.error = null
    for (const logged of this.clicks.keys()) {
      if (logged > tick) this.clicks.delete(logged)
    }
    while (this.checkpoints.at(-1)!.tick > tick) this.checkpoints.pop()
    return this.world.displayCells()
  }

  reset(): Change[] {
    this.world = this.restore(this.cold, this.randomness, this.detail)
    this.tick = 0
    this.error = null
    this.clicks.clear()
    this.checkpoints.length = 1
    this.checkpoints[0] = this.cold
    return this.world.displayCells()
  }

  private worldAt(tick: number, randomness: TickRandomness, detail: boolean): World {
    const checkpoint = this.checkpoints.findLast((point) => point.tick <= tick)!
    const world = this.restore(checkpoint, randomness, detail)
    for (let t = checkpoint.tick + 1; t <= tick; t++) {
      advanceLive(world, randomness, t, this.clicks.get(t))
    }
    return world
  }

  private restore(checkpoint: LiveCheckpoint, randomness: TickRandomness, trace: boolean): World {
    return World.restore(this.ctx, checkpoint.record, randomness, {
      gameTime: checkpoint.tick,
      trace,
      transient: checkpoint.transient,
    })
  }
}

export function advanceLive(
  world: World,
  randomness: TickRandomness,
  tick: number,
  action?: ActionInput,
): LiveTick {
  let click: Frame | null = null
  if (action && !actionTargetReason(world, action)) {
    randomness.begin(tick, "entry")
    click = world.entry(action, "live")
  }
  const speed = world.gamerules.randomTickSpeed
  let positions: Iterable<Pos> | undefined
  if (speed > 0) {
    randomness.begin(tick, "randomTicks")
    positions = sampleRandomTicks(world, randomness.stream(), speed)
  }
  randomness.begin(tick, "step")
  return { tick, click, frame: world.step(positions) }
}
