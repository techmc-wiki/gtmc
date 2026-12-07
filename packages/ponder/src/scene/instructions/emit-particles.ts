import type { ParticleEmitter } from "../../api"
import { toVec3, type Vec3, type Vec3Like } from "../../math"
import { TickingInstruction } from "../instruction"
import type { PonderScene } from "../scene"

/**
 * Emits particles at a scene location for a number of ticks.
 *
 * The fractional part of `amountPerCycle` is a per-tick probability, so
 * fractions average out over the run instead of being dropped.
 */
export class EmitParticlesInstruction extends TickingInstruction {
  private readonly location: Vec3
  private readonly wholePerCycle: number
  private readonly fractionPerCycle: number

  constructor(
    location: Vec3Like,
    private readonly emitter: ParticleEmitter,
    amountPerCycle: number,
    cycles: number,
  ) {
    super(false, cycles)
    this.location = toVec3(location)
    this.wholePerCycle = Math.floor(amountPerCycle)
    this.fractionPerCycle = amountPerCycle - this.wholePerCycle
  }

  override tick(scene: PonderScene): void {
    super.tick(scene)

    if (this.total === 0) return

    const amount = this.wholePerCycle + (scene.rand.next() < this.fractionPerCycle ? 1 : 0)
    for (let i = 0; i < amount; i++) scene.particles.emit(this.emitter, this.location)
  }
}
