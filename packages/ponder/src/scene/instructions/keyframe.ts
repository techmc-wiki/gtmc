import { PonderInstruction } from "../instruction"
import type { PonderScene } from "../scene"

/**
 * Marks a keyframe on the scene timeline.
 *
 * A lazy keyframe is placed a few ticks later so it lands after the transition
 * that precedes it rather than on its first frame.
 */
export class KeyframeInstruction extends PonderInstruction {
  constructor(private readonly delayed: boolean) {
    super()
  }

  override isComplete(): boolean {
    return true
  }

  override tick(): void {}

  override onScheduled(scene: PonderScene): void {
    scene.markKeyframe(this.delayed ? 6 : 0)
  }
}
