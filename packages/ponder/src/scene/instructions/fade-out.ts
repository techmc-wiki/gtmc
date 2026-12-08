import type { SectionLink } from "../../api"
import { DIRECTION_NORMAL, Vec3, oppositeDirection, type Direction } from "../../math"
import { WorldSectionElement } from "../elements/world-section"
import { TickingInstruction } from "../instruction"
import type { PonderScene } from "../scene"

/** Fades a previously linked section out and hides it. */
export class FadeOutOfSceneInstruction extends TickingInstruction {
  private section: WorldSectionElement | null = null

  constructor(
    fadeTicks: number,
    private readonly direction: Direction,
    private readonly link: SectionLink,
  ) {
    super(false, fadeTicks)
  }

  protected override firstTick(scene: PonderScene): void {
    const element = scene.resolve(this.link)
    if (!(element instanceof WorldSectionElement)) return

    this.section = element
    const normal = DIRECTION_NORMAL[oppositeDirection(this.direction)]
    element.fadeVec = new Vec3(normal[0], normal[1], normal[2]).scale(0.5)
  }

  override tick(scene: PonderScene): void {
    super.tick(scene)

    const section = this.section
    if (!section) return

    const f = this.total === 0 ? 0 : this.remaining / this.total
    section.fade.setValue(1 - (1 - f) * (1 - f))

    if (this.isComplete()) section.setVisible(false)
  }

  override reset(scene: PonderScene): void {
    super.reset(scene)
    this.section = null
  }
}
