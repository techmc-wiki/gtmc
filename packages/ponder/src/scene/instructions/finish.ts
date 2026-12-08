import { PonderInstruction } from "../instruction"
import type { PonderScene } from "../scene"

/** Ends the scene as soon as it is scheduled, freezing the timeline length. */
export class MarkAsFinishedInstruction extends PonderInstruction {
  private done = false

  override isComplete(): boolean {
    return this.done
  }

  override tick(scene: PonderScene): void {
    this.done = true
    scene.finished = true
  }

  override reset(): void {
    this.done = false
  }

  override onScheduled(scene: PonderScene): void {
    scene.stopCounting()
  }
}
