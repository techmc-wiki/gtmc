import type { TextWindowElement } from "../elements/text-window"
import { TickingInstruction } from "../instruction"
import type { PonderScene } from "../scene"

const FADE_TICKS = 5

/**
 * Shows a text window for a duration, fading it in and out over five ticks on
 * each side of the window.
 */
export class TextInstruction extends TickingInstruction {
  private element: TextWindowElement | null = null

  constructor(
    private readonly text: TextWindowElement,
    duration: number,
  ) {
    super(false, duration + FADE_TICKS * 2)
  }

  protected override firstTick(scene: PonderScene): void {
    this.element = this.text
    this.text.fade.startWithValue(0)
    scene.addElement(this.text)
  }

  override tick(scene: PonderScene): void {
    super.tick(scene)

    const element = this.element
    if (!element) return

    element.fade.setValue(windowFadeOpacity(this.total - this.remaining, this.remaining))
    if (this.isComplete()) scene.removeElement(element)
  }

  override reset(scene: PonderScene): void {
    super.reset(scene)
    this.element = null
  }
}

/** Square fade-in and fade-out shared by text and input windows. */
export function windowFadeOpacity(elapsed: number, remaining: number): number {
  if (elapsed < FADE_TICKS) return (elapsed / FADE_TICKS) ** 2
  if (remaining < FADE_TICKS) return (remaining / FADE_TICKS) ** 2
  return 1
}
