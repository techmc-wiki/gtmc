import type { AABB, PonderPalette, Vec3 } from "../../math"
import type { Selection } from "../../world/selection"
import { TickingInstruction } from "../instruction"
import type { PonderScene } from "../scene"

const OUTLINE_WIDTH = 1 / 16
const BIG_LINE_WIDTH = 1 / 8

abstract class OutlineInstruction extends TickingInstruction {
  constructor(duration: number) {
    super(false, duration)
  }

  override tick(scene: PonderScene): void {
    super.tick(scene)
    this.refresh(scene)
  }

  protected abstract refresh(scene: PonderScene): void
}

/** Outlines the outer edges of a set of blocks. */
export class ClusterOutlineInstruction extends OutlineInstruction {
  color: PonderPalette

  constructor(
    private readonly slot: unknown,
    color: PonderPalette,
    private readonly selection: Selection,
    duration: number,
  ) {
    super(duration)
    this.color = color
  }

  protected override refresh(scene: PonderScene): void {
    scene.outliner.showCluster(this.color, this.slot, this.selection)
  }
}

/** Draws a chasing outline around a box. */
export class AabbOutlineInstruction extends OutlineInstruction {
  color: PonderPalette

  constructor(
    private readonly slot: unknown,
    color: PonderPalette,
    private readonly box: AABB,
    duration: number,
  ) {
    super(duration)
    this.color = color
  }

  protected override refresh(scene: PonderScene): void {
    scene.outliner.showAabb(this.color, this.slot, this.box)
  }
}

/** Draws a straight line between two scene points. */
export class LineOutlineInstruction extends OutlineInstruction {
  color: PonderPalette

  constructor(
    private readonly slot: unknown,
    color: PonderPalette,
    private readonly from: Vec3,
    private readonly to: Vec3,
    private readonly big: boolean,
    duration: number,
  ) {
    super(duration)
    this.color = color
  }

  protected override refresh(scene: PonderScene): void {
    scene.outliner.showLine(
      this.color,
      this.slot,
      this.from,
      this.to,
      this.big ? BIG_LINE_WIDTH : OUTLINE_WIDTH,
    )
  }
}
