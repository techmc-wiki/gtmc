import { SimError } from "../errors"
import type { JavaRandom, RuleWorld } from "../rules/registry"
import type { Pos } from "../wire"
import { explode } from "./explosion"
import { updateWaterState } from "./fluid"
import { move } from "./move"
import type { EntityState } from "./types"

type Tnt = Extract<EntityState, { kind: "tnt" }>
const f = Math.fround

export function spawnTnt(w: RuleWorld, [x, y, z]: Pos, random: JavaRandom): Tnt {
  const angle = random.nextDouble() * f(2 * Math.PI)
  const tnt = w.spawnEntity({
    kind: "tnt",
    pos: [x + 0.5, y, z + 0.5],
    vel: [-Math.sin(angle) * 0.02, f(0.2), -Math.cos(angle) * 0.02],
    fuse: 80,
    onGround: false,
    fallDistance: 0,
    slow: null,
    supportingBlock: null,
    forceSupportUpdate: false,
    touchingWater: false,
    fireTicks: -1,
  })
  if (tnt.kind !== "tnt") throw new SimError("E_ENGINE_FAULT", "expected a spawned TNT entity")
  return tnt
}

export function primeTnt(w: RuleWorld, pos: Pos): void {
  spawnTnt(w, pos, w.sample("tntPrime", pos))
}

export function tickTnt(w: RuleWorld, tnt: Tnt): void {
  const [vx, vy, vz] = tnt.vel
  tnt.vel = [vx, vy - 0.04, vz]
  move(w, tnt, tnt.vel)
  const [x, y, z] = tnt.vel
  tnt.vel = tnt.onGround
    ? [x * 0.98 * 0.7, y * 0.98 * -0.5, z * 0.98 * 0.7]
    : [x * 0.98, y * 0.98, z * 0.98]
  if (--tnt.fuse <= 0) {
    w.removeEntity(tnt)
    explode(w, tnt)
  } else {
    tnt.touchingWater = updateWaterState(w, tnt)
    if (tnt.touchingWater) tnt.fireTicks = 0
  }
}
