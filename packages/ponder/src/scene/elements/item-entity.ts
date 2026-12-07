import { mat4 } from "gl-matrix"

import type { ItemEntityHandle } from "../../api"
import { Vec3, type Vec3Like, toVec3 } from "../../math"
import type { SceneRandom } from "../random"
import type { PonderScene } from "../scene"

/**
 * An item dropped into the scene that falls, slides and bobs.
 *
 * Collision treats every non-air level block as a full cube, like a dropping
 * item entity; the item is rendered at 1/16 scale around its centre.
 */
export class ItemEntityElement {
  readonly kind = "entity" as const

  readonly key: string
  item: string
  position: Vec3
  prevPos: Vec3
  motion: Vec3
  age = 0
  bobOffset: number
  onGround = false
  alive = true

  constructor(key: string, item: string, pos: Vec3Like, motion: Vec3Like, rand?: SceneRandom) {
    this.key = key
    this.item = item.includes(":") ? item : `minecraft:${item}`
    this.position = toVec3(pos)
    this.prevPos = this.position
    this.motion = toVec3(motion)
    this.bobOffset = (rand?.next() ?? 0) * Math.PI * 2
  }

  /** Alias used by code that reads `pos` like the other scene elements. */
  get pos(): Vec3 {
    return this.position
  }

  setPosition(value: Vec3Like): void {
    this.position = toVec3(value)
    this.prevPos = this.position
  }

  setMotion(value: Vec3Like): void {
    this.motion = toVec3(value)
  }

  setItem(id: string): void {
    this.item = id.includes(":") ? id : `minecraft:${id}`
  }

  discard(): void {
    this.alive = false
  }

  tick(scene: PonderScene): void {
    if (!this.alive) return

    this.prevPos = this.position
    this.onGround = false

    let motion = new Vec3(this.motion.x, this.motion.y - 0.04, this.motion.z)
    let x = this.position.x
    let y = this.position.y
    let z = this.position.z

    const nextY = y + motion.y
    if (motion.y < 0 && this.solid(scene, x, nextY, z)) {
      y = Math.floor(nextY) + 1
      motion = new Vec3(motion.x, 0, motion.z)
      this.onGround = true
    } else {
      y = nextY
    }

    const nextX = x + motion.x
    if (motion.x !== 0 && this.solid(scene, nextX, y, z)) {
      motion = new Vec3(0, motion.y, motion.z)
    } else {
      x = nextX
    }

    const nextZ = z + motion.z
    if (motion.z !== 0 && this.solid(scene, x, y, nextZ)) {
      motion = new Vec3(motion.x, motion.y, 0)
    } else {
      z = nextZ
    }

    const horizontalFriction = this.onGround ? 0.588 : 0.98
    motion = new Vec3(motion.x * horizontalFriction, motion.y * 0.98, motion.z * horizontalFriction)
    if (this.onGround) motion = new Vec3(motion.x, motion.y * -0.5, motion.z)

    this.position = new Vec3(x, y, z)
    this.motion = motion
    this.age += 1
  }

  /** Column-major item transform: bob, spin, then the 1/16 item scale. */
  renderTransform(pt: number): mat4 {
    const position = this.prevPos.lerp(this.position, pt)
    const tick = this.age + pt
    const matrix = mat4.create()

    mat4.translate(matrix, matrix, [position.x, position.y, position.z])
    mat4.translate(matrix, matrix, [0, Math.sin(tick / 10 + this.bobOffset) * 0.1 + 0.1, 0])
    mat4.rotateY(matrix, matrix, tick / 20 + this.bobOffset)
    mat4.scale(matrix, matrix, [1 / 16, 1 / 16, 1 / 16])
    mat4.translate(matrix, matrix, [-8, -8, -8])
    return matrix
  }

  createHandle(): ItemEntityHandle {
    const handle: ItemEntityHandle = {
      position: this.position,
      motion: this.motion,
      item: this.item,
      setPosition: (value) => this.setPosition(value),
      setMotion: (value) => this.setMotion(value),
      setItem: (id) => this.setItem(id),
      discard: () => this.discard(),
    }
    Object.defineProperties(handle, {
      position: { get: () => this.position, enumerable: true },
      motion: { get: () => this.motion, enumerable: true },
      item: { get: () => this.item, enumerable: true },
    })
    return handle
  }

  private solid(scene: PonderScene, x: number, y: number, z: number): boolean {
    const pos: [number, number, number] = [Math.floor(x), Math.floor(y), Math.floor(z)]
    if (!scene.level.isInside(pos)) return false
    return scene.level.getBlock(pos) !== null
  }
}
