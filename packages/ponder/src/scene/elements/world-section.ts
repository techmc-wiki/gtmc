import { mat4 } from "gl-matrix"

import { Vec3 } from "../../math"
import { Selection } from "../../world/selection"
import { LerpedFloat } from "../lerped-float"
import type { PonderScene } from "../scene"

const DEG_TO_RAD = Math.PI / 180

/**
 * A subset of the level rendered as one transformable group.
 *
 * Ponder moves blocks around by taking them out of the base section and giving
 * them their own section, which can then fade, move and rotate independently.
 */
export class WorldSectionElement {
  readonly kind = "section" as const

  selection: Selection
  visible = true
  readonly fade = new LerpedFloat(0)
  fadeVec: Vec3 | null = null

  offset = Vec3.ZERO
  prevOffset = Vec3.ZERO
  rotation = Vec3.ZERO
  prevRotation = Vec3.ZERO
  centerOfRotation: Vec3

  /** Bumped whenever the block selection changes, so the renderer remeshes. */
  meshVersion = 0

  /**
   * `neighbours` hide the faces they cover. By default only the section's own blocks do. Pass the
   * whole when several sections that never move apart draw it together.
   */
  constructor(
    selection?: Selection,
    readonly neighbours?: Selection,
  ) {
    this.selection = selection ?? new Selection()
    this.centerOfRotation = selection ? selection.getCenter() : Vec3.ZERO
  }

  set(selection: Selection): void {
    this.selection = selection
    this.queueRedraw()
  }

  add(selection: Selection): void {
    this.selection = this.selection.add(selection)
    this.queueRedraw()
  }

  erase(selection: Selection): void {
    this.selection = this.selection.substract(selection)
    this.queueRedraw()
  }

  /** Hides this section and hands its blocks to another section. */
  mergeOnto(other: WorldSectionElement): void {
    this.setVisible(false)
    if (other.selection.isEmpty()) other.set(this.selection)
    else other.add(this.selection)
  }

  setVisible(visible: boolean): void {
    this.visible = visible
  }

  queueRedraw(): void {
    this.meshVersion += 1
  }

  getCenter(): Vec3 {
    return this.selection.getCenter()
  }

  tick(scene: PonderScene): void {
    void scene
    this.prevOffset = this.offset
    this.prevRotation = this.rotation
    this.fade.tickChaser()
  }

  /**
   * Column-major model matrix: fade translation, then rotation around the
   * configured center of rotation.
   */
  modelMatrix(pt: number): mat4 {
    const fade = this.fade.get(pt)
    const offset = this.prevOffset.lerp(this.offset, pt)
    const shift = this.fadeVec ? offset.add(this.fadeVec.scale(fade - 1)) : offset
    const rotation = this.prevRotation.lerp(this.rotation, pt)
    const center = this.centerOfRotation

    const matrix = mat4.create()
    mat4.translate(matrix, matrix, [shift.x + center.x, shift.y + center.y, shift.z + center.z])
    mat4.rotateX(matrix, matrix, rotation.x * DEG_TO_RAD)
    mat4.rotateY(matrix, matrix, rotation.y * DEG_TO_RAD)
    mat4.rotateZ(matrix, matrix, rotation.z * DEG_TO_RAD)
    mat4.translate(matrix, matrix, [-center.x, -center.y, -center.z])
    return matrix
  }

  /**
   * Light emitted by the fade, on vanilla's lightmap curve.
   *
   * Fading sections light up from a dim 5/15 to full daylight as they appear.
   */
  brightness(pt: number): number {
    const fade = this.fade.get(pt)
    const light = (5 + fade * 10) / 15
    return light / (4 - 3 * light)
  }
}
