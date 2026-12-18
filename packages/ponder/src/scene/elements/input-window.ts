import { Vec3, type Pointing } from "../../math"
import { LerpedFloat } from "../lerped-float"
import type { PonderScene } from "../scene"

export type InputAction = "left" | "right" | "scroll"
export type InputModifier = "sneak" | "ctrl"

/**
 * A speech-box hint that shows which mouse or keyboard input the viewer should
 * use at a point in the scene.
 */
export class InputWindowElement {
  readonly kind = "input" as const

  readonly key: string
  sceneSpace = Vec3.ZERO
  pointing: Pointing = "down"
  item: string | null = null
  action: InputAction | null = null
  modifier: InputModifier | null = null
  readonly fade = new LerpedFloat(0)

  constructor(key: string) {
    this.key = key
  }

  tick(scene: PonderScene): void {
    void scene
  }
}
