import { Identifier } from "deepslate/core"

import type { ParticleEmitter } from "../../api"
import { type BlockPosLike, Vec3, type Vec3Like, toBlockPos, toVec3 } from "../../math"
import { parseBlockState, type PonderBlockState } from "../../world/block-state"
import type { PonderScene } from "../scene"

/** Particle kinds that map directly onto a vanilla particle type. */
export type BasicParticleType =
  | "flame"
  | "smoke"
  | "lava"
  | "bubble"
  | "happy_villager"
  | "note"
  | "poof"

/** Explicit atlas rectangle used by block particles. */
export interface ParticleSpriteRect {
  texture: string
  u0: number
  v0: number
  u1: number
  v1: number
}

export type ParticleSprite = string | ParticleSpriteRect

export type ParticleColor = [number, number, number, number]

/** One live scene particle; positions and sprites are read by the renderer. */
export interface Particle {
  pos: Vec3
  prevPos: Vec3
  motion: Vec3
  size: number
  color: ParticleColor
  sprite: ParticleSprite
  age: number
  lifetime: number
  gravity: number
  friction: number
  collides: boolean
  spriteIds: string[]
}

const CAPACITY = 2048

const DUST_SPRITES: readonly string[] = [
  "minecraft:particle/generic_7",
  "minecraft:particle/generic_6",
  "minecraft:particle/generic_5",
  "minecraft:particle/generic_4",
  "minecraft:particle/generic_3",
  "minecraft:particle/generic_2",
  "minecraft:particle/generic_1",
  "minecraft:particle/generic_0",
]

const BASIC_SPRITE_FALLBACK: Record<BasicParticleType, string> = {
  flame: "minecraft:particle/flame",
  smoke: "minecraft:particle/smoke",
  lava: "minecraft:particle/lava",
  bubble: "minecraft:particle/bubble",
  happy_villager: "minecraft:particle/happy_villager",
  note: "minecraft:particle/note",
  poof: "minecraft:particle/poof",
}

/**
 * Particle simulation for one scene.
 *
 * Randomness comes from the scene RNG, which `begin()` reseeds, so seeking to a
 * tick produces the same particles as playing to it. Spawning is suppressed
 * while the scene is skipping, matching Ponder: seeking must not create
 * thousands of throwaway particles.
 */
export class ParticleSystem {
  readonly particles: Particle[] = []

  private readonly scene: PonderScene

  constructor(scene: PonderScene) {
    this.scene = scene
  }

  clear(): void {
    this.particles.length = 0
  }

  /** Spawns one of the fixed vanilla particle types. */
  spawn(type: BasicParticleType, pos: Vec3Like, motion: Vec3Like): void {
    const rand = this.scene.rand
    const jitter = () => rand.next() * 0.8 + 0.2

    let lifetime: number
    let gravity = 0
    let friction = 0.96
    let size = 0.1
    let color: ParticleColor = [1, 1, 1, 1]
    let collides = false

    switch (type) {
      case "flame":
        lifetime = 8 / jitter() + 4
        break
      case "smoke":
        lifetime = 8 / jitter()
        gravity = -0.1
        color = [0.5, 0.5, 0.5, 1]
        break
      case "lava":
        lifetime = 16 / jitter()
        gravity = 0.75
        friction = 0.999
        collides = true
        break
      case "bubble":
        lifetime = 8 / jitter()
        gravity = -0.05
        friction = 0.85
        size = 0.05
        break
      case "happy_villager":
        lifetime = 20
        friction = 1
        break
      case "note": {
        lifetime = 6
        friction = 0.66
        const rgb = hsvToRgb(rand.next(), 1, 1)
        color = [rgb[0], rgb[1], rgb[2], 1]
        break
      }
      case "poof":
        lifetime = 8 / jitter()
        friction = 0.9
        break
    }

    const sprites = this.sprites(type, [BASIC_SPRITE_FALLBACK[type]])
    const particle = this.create(
      toVec3(pos),
      type === "happy_villager" ? Vec3.ZERO : toVec3(motion),
      size,
      color,
      sprites[0] ?? BASIC_SPRITE_FALLBACK[type],
      lifetime,
      gravity,
      friction,
      collides,
    )
    if (particle) particle.spriteIds = sprites
  }

  /** Red dust particles used by redstone indications and `dust` emitters. */
  spawnDust(pos: Vec3Like, color: number, scale: number, motion: Vec3Like): void {
    const rand = this.scene.rand
    const sprites = this.sprites("particle/generic", DUST_SPRITES)
    const brightness = 0.6 + 0.4 * rand.next()
    const rgb = colorToRgb(color, brightness)
    const spread = new Vec3(
      (rand.next() - 0.5) * 0.2,
      (rand.next() - 0.5) * 0.2,
      (rand.next() - 0.5) * 0.2,
    )

    const particle = this.create(
      toVec3(pos),
      toVec3(motion).scale(0.1).add(spread),
      0.075 * scale,
      [rgb[0], rgb[1], rgb[2], 1],
      sprites[0] ?? DUST_SPRITES[0],
      Math.floor((8 / (rand.next() * 0.8 + 0.2)) * scale),
      0,
      0.96,
      false,
    )
    if (particle) particle.spriteIds = sprites
  }

  /** A texture-crumble particle from a block's particle texture. */
  spawnBlock(pos: Vec3Like, state: PonderBlockState, motion: Vec3Like): void {
    const texture = this.scene.resources.getBlock(state.name)?.particleTexture
    if (!texture) return

    const rand = this.scene.rand
    const uv = this.scene.resources.getTextureUV(
      Identifier.parse(texture.includes(":") ? texture : `minecraft:${texture}`),
    )
    const cellX = Math.floor(rand.next() * 4)
    const cellY = Math.floor(rand.next() * 4)
    const cellU = (uv[2] - uv[0]) / 4
    const cellV = (uv[3] - uv[1]) / 4

    this.create(
      toVec3(pos),
      toVec3(motion),
      0.05 + rand.next() * 0.05,
      [1, 1, 1, 1],
      {
        texture,
        u0: uv[0] + cellU * cellX,
        v0: uv[1] + cellV * cellY,
        u1: uv[0] + cellU * (cellX + 1),
        v1: uv[1] + cellV * (cellY + 1),
      },
      Math.floor(4 / (rand.next() * 0.9 + 0.1)),
      1,
      0.98,
      true,
    )
  }

  /** The 4x4x4 crumble burst shown when a block is destroyed. */
  spawnBlockDestroy(state: PonderBlockState, pos: BlockPosLike): void {
    const block = toBlockPos(pos)
    for (let x = 0; x < 4; x += 1) {
      for (let y = 0; y < 4; y += 1) {
        for (let z = 0; z < 4; z += 1) {
          const location = new Vec3(
            block.x + (x + 0.5) / 4,
            block.y + (y + 0.5) / 4,
            block.z + (z + 0.5) / 4,
          )
          const motion = new Vec3(
            ((x + 0.5) / 4 - 0.5) * 0.15,
            ((y + 0.5) / 4 - 0.5) * 0.15,
            ((z + 0.5) / 4 - 0.5) * 0.15,
          )
          this.spawnBlock(location, state, motion)
        }
      }
    }
  }

  /** Alias matching the instruction-facing name. */
  spawnDestroyEffect(pos: BlockPosLike, state: PonderBlockState): void {
    this.spawnBlockDestroy(state, pos)
  }

  /** Spawns whatever a `ParticleEmitter` describes at a location. */
  emit(emitter: ParticleEmitter, location: Vec3Like): void {
    const pos = emitter.withinBlockSpace ? this.withinBlock(location) : toVec3(location)
    const options = emitter.particle

    if (typeof options === "string") {
      this.spawn(options, pos, emitter.motion)
      return
    }

    if (options.type === "dust") {
      this.spawnDust(pos, options.color, options.scale ?? 1, emitter.motion)
      return
    }

    const state =
      typeof options.state === "string"
        ? parseBlockState(options.state, this.scene.resources)
        : options.state
    this.spawnBlock(pos, state, emitter.motion)
  }

  tick(): void {
    const particles = this.particles
    for (let i = particles.length - 1; i >= 0; i -= 1) {
      const particle = particles[i]
      particle.prevPos = particle.pos

      let motion = new Vec3(
        particle.motion.x,
        particle.motion.y - particle.gravity * 0.04,
        particle.motion.z,
      )

      let x = particle.pos.x
      let y = particle.pos.y
      let z = particle.pos.z

      const nextY = y + motion.y
      if (particle.collides && motion.y < 0 && this.solid(x, nextY, z)) {
        y = Math.floor(nextY) + 1
        motion = new Vec3(motion.x, 0, motion.z)
      } else {
        y = nextY
      }

      const nextX = x + motion.x
      if (particle.collides && motion.x !== 0 && this.solid(nextX, y, z)) {
        motion = new Vec3(0, motion.y, motion.z)
      } else {
        x = nextX
      }

      const nextZ = z + motion.z
      if (particle.collides && motion.z !== 0 && this.solid(x, y, nextZ)) {
        motion = new Vec3(motion.x, motion.y, 0)
      } else {
        z = nextZ
      }

      particle.pos = new Vec3(x, y, z)
      particle.motion = motion.scale(particle.friction)
      particle.age += 1

      if (particle.spriteIds.length > 0) {
        const count = particle.spriteIds.length
        const index =
          particle.lifetime <= 0 ? 0 : Math.floor((particle.age * (count - 1)) / particle.lifetime)
        particle.sprite = particle.spriteIds[Math.min(count - 1, Math.max(0, index))]
      }

      if (particle.age >= particle.lifetime) {
        particles[i] = particles[particles.length - 1]
        particles.pop()
      }
    }
  }

  private create(
    pos: Vec3,
    motion: Vec3,
    size: number,
    color: ParticleColor,
    sprite: ParticleSprite,
    lifetime: number,
    gravity: number,
    friction: number,
    collides: boolean,
  ): Particle | null {
    if (this.scene.skipping || this.particles.length >= CAPACITY) return null

    const particle: Particle = {
      pos,
      prevPos: pos,
      motion,
      size,
      color,
      sprite,
      age: 0,
      lifetime: Math.max(1, Math.round(lifetime)),
      gravity,
      friction,
      collides,
      spriteIds: [],
    }
    this.particles.push(particle)
    return particle
  }

  private sprites(key: string, fallback: readonly string[]): string[] {
    const resolved = this.scene.resources.getParticleSprites(
      key.includes(":") ? key : `minecraft:${key}`,
    )
    return resolved.length > 0 ? resolved : [...fallback]
  }

  private withinBlock(location: Vec3Like): Vec3 {
    const value = toVec3(location)
    const rand = this.scene.rand
    return new Vec3(
      Math.floor(value.x) + rand.next(),
      Math.floor(value.y) + rand.next(),
      Math.floor(value.z) + rand.next(),
    )
  }

  private solid(x: number, y: number, z: number): boolean {
    const level = this.scene.level
    const pos: [number, number, number] = [Math.floor(x), Math.floor(y), Math.floor(z)]
    if (!level.isInside(pos)) return false
    return level.getBlock(pos) !== null
  }
}

function hsvToRgb(h: number, s: number, v: number): [number, number, number] {
  const sector = h * 6
  const i = Math.floor(sector)
  const f = sector - i
  const p = v * (1 - s)
  const q = v * (1 - s * f)
  const t = v * (1 - s * (1 - f))

  switch (i % 6) {
    case 0:
      return [v, t, p]
    case 1:
      return [q, v, p]
    case 2:
      return [p, v, t]
    case 3:
      return [p, q, v]
    case 4:
      return [t, p, v]
    default:
      return [v, p, q]
  }
}

function colorToRgb(color: number, brightness: number): [number, number, number] {
  return [
    (((color >> 16) & 0xff) / 255) * brightness,
    (((color >> 8) & 0xff) / 255) * brightness,
    ((color & 0xff) / 255) * brightness,
  ]
}
