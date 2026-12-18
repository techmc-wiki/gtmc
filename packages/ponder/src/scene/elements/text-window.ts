import type { LocalizedText } from "../../i18n"
import { type Vec3, type PonderPalette } from "../../math"
import { LerpedFloat } from "../lerped-float"
import type { PonderScene } from "../scene"

/**
 * A block of explanatory text drawn over the scene.
 *
 * The matching text instruction owns the fade; the element only stores the
 * presentation state and the current opacity.
 */
export class TextWindowElement {
  readonly kind = "text" as const

  readonly key: string
  text: LocalizedText = ""
  params: (string | number)[] = []
  palette: PonderPalette = "white"
  /** Explicit CSS color for the window's rule and connector, overriding the palette mix. */
  color: string | null = null
  pointAt: Vec3 | null = null
  nearScene = false
  /**
   * A floating tag anchored to its `pointAt`, laid out beside the block
   * instead of in the fixed right column.
   */
  floatNear = false
  independentY = 0
  readonly fade = new LerpedFloat(0)

  constructor(key: string) {
    this.key = key
  }

  tick(scene: PonderScene): void {
    void scene
  }
}
