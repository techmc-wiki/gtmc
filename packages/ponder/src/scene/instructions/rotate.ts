import { PonderInstruction } from "../instruction"
import type { PonderScene } from "../scene"

/** Rotates the scene around its vertical axis with an exponential chase. */
export class RotateSceneInstruction extends PonderInstruction {
  private done = false

  constructor(private readonly degrees: number) {
    super()
  }

  override isComplete(): boolean {
    return this.done
  }

  override tick(scene: PonderScene): void {
    this.done = true
    const rotation = scene.yRotation
    rotation.chase(rotation.target + this.degrees, 0.1, "exp")
  }

  override reset(): void {
    this.done = false
  }
}
