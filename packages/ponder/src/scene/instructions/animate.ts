import type { SectionLink } from "../../api"
import type { Vec3 } from "../../math"
import { WorldSectionElement } from "../elements/world-section"
import { TickingInstruction } from "../instruction"
import type { PonderScene } from "../scene"

/** Moves or rotates a section over time. */
export class AnimateWorldSectionInstruction extends TickingInstruction {
  private section: WorldSectionElement | null = null
  private target: Vec3 | null = null
  private readonly step: Vec3

  constructor(
    private readonly link: SectionLink,
    private readonly kind: "move" | "rotate",
    private readonly delta: Vec3,
    ticks: number,
  ) {
    super(false, ticks)
    this.step = delta.scale(ticks > 0 ? 1 / ticks : 0)
  }

  protected override firstTick(scene: PonderScene): void {
    const element = scene.resolve(this.link)
    if (!(element instanceof WorldSectionElement)) return

    this.section = element
    this.target = (this.kind === "move" ? element.offset : element.rotation).add(this.delta)

    if (this.total === 0) this.applyTarget(element)
  }

  override tick(scene: PonderScene): void {
    super.tick(scene)

    const section = this.section
    const target = this.target
    if (!section || !target || this.total === 0) return

    if (this.isComplete()) {
      this.applyTarget(section)
    } else if (this.kind === "move") {
      section.offset = section.offset.add(this.step)
    } else {
      section.rotation = section.rotation.add(this.step)
    }
  }

  override reset(scene: PonderScene): void {
    super.reset(scene)
    this.section = null
    this.target = null
  }

  private applyTarget(section: WorldSectionElement): void {
    const target = this.target
    if (!target) return

    if (this.kind === "move") {
      section.offset = target
    } else {
      section.rotation = target
    }
  }
}
