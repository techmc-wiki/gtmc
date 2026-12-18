import { PonderError } from "../errors"
import type { PonderScene } from "./scene"

/**
 * One step of a scene program.
 *
 * The scene ticks the active schedule in order and stops after a blocking
 * instruction until it completes; non-blocking instructions are skipped past
 * while they keep running in the background.
 */
export abstract class PonderInstruction {
  isBlocking(): boolean {
    return false
  }

  abstract isComplete(): boolean
  abstract tick(scene: PonderScene): void

  reset(scene: PonderScene): void {
    void scene
  }
  onScheduled(scene: PonderScene): void {
    void scene
  }

  static simple(run: (scene: PonderScene) => void): PonderInstruction {
    return simple(run)
  }
}

/**
 * An instruction that takes a fixed number of ticks.
 *
 * Blocking instructions extend the scene's total duration when scheduled, so
 * the timeline knows how long the scene will run before it ends.
 */
export class TickingInstruction extends PonderInstruction {
  readonly total: number
  remaining: number

  private readonly blocking: boolean

  constructor(blocking: boolean, ticks: number) {
    super()
    if (!Number.isFinite(ticks) || ticks < 0) {
      throw new PonderError("Instruction duration must be a non-negative finite number of ticks")
    }
    this.blocking = blocking
    this.total = this.remaining = Math.round(ticks)
  }

  override isBlocking(): boolean {
    return this.blocking
  }

  override isComplete(): boolean {
    return this.remaining === 0
  }

  override onScheduled(scene: PonderScene): void {
    if (this.blocking && !scene.stoppedCounting) scene.totalTime += this.total
  }

  override reset(_scene: PonderScene): void {
    this.remaining = this.total
  }

  override tick(scene: PonderScene): void {
    if (this.remaining === this.total) this.firstTick(scene)
    if (this.remaining > 0) this.remaining -= 1
  }

  /** Runs on the instruction's first tick, before the tick is counted. */
  protected firstTick(scene: PonderScene): void {
    void scene
  }
}

/** A non-blocking instruction that runs a callback once and completes. */
export function simple(run: (scene: PonderScene) => void): PonderInstruction {
  return new (class extends TickingInstruction {
    constructor() {
      super(false, 1)
    }

    protected override firstTick(scene: PonderScene): void {
      run(scene)
    }
  })()
}
