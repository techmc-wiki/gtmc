import type { SectionLink } from "../../api"
import { DIRECTION_NORMAL, Vec3, type Direction } from "../../math"
import type { Selection } from "../../world/selection"
import { WorldSectionElement } from "../elements/world-section"
import { TickingInstruction } from "../instruction"
import type { PonderScene } from "../scene"

/**
 * Fades a section of the level into view.
 *
 * The section slides toward its final place while it fades in. When a merge
 * target is given the temporary section is merged into the target section once
 * the animation completes, so later instructions animate it as part of the
 * target.
 */
export class DisplayWorldSectionInstruction extends TickingInstruction {
  private section: WorldSectionElement | null = null

  constructor(
    fadeTicks: number,
    private readonly direction: Direction,
    private readonly selection: Selection,
    private readonly mergeTarget: "base" | SectionLink | null,
    private readonly link?: SectionLink,
  ) {
    super(false, fadeTicks)
  }

  protected override firstTick(scene: PonderScene): void {
    const section = new WorldSectionElement()
    section.set(this.selection)

    const normal = DIRECTION_NORMAL[this.direction]
    section.fadeVec = new Vec3(normal[0], normal[1], normal[2]).scale(0.5)
    section.fade.startWithValue(this.total === 0 ? 1 : 0)

    scene.addElement(section)
    if (this.link) scene.linkElement(this.link, section)
    this.section = section
  }

  override tick(scene: PonderScene): void {
    super.tick(scene)

    const section = this.section
    if (!section) return

    if (this.total > 0) {
      const f = this.remaining / this.total
      section.fade.setValue(1 - f * f)
    } else {
      section.fade.startWithValue(1)
    }

    if (this.isComplete()) this.merge(scene, section)
  }

  override reset(scene: PonderScene): void {
    super.reset(scene)
    this.section = null
  }

  private merge(scene: PonderScene, section: WorldSectionElement): void {
    if (this.mergeTarget === null) return

    const target = this.mergeTarget === "base" ? scene.baseSection : scene.resolve(this.mergeTarget)
    if (target instanceof WorldSectionElement) section.mergeOnto(target)
  }
}
