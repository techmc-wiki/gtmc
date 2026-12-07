import type { InputWindowElement } from "../elements/input-window"
import { TickingInstruction } from "../instruction"
import type { PonderScene } from "../scene"
import { windowFadeOpacity } from "./text"

/** Shows a mouse/keyboard input hint for a duration. */
export class InputInstruction extends TickingInstruction {
  private element: InputWindowElement | null = null

  constructor(
    private readonly input: InputWindowElement,
    duration: number,
  ) {
    super(false, duration + 10)
  }

  protected override firstTick(scene: PonderScene): void {
    this.element = this.input
    this.input.fade.startWithValue(0)
    scene.addElement(this.input)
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
