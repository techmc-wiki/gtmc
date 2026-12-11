import type { CheckpointRecord } from "../world/world"
import { boxOf } from "./move"
import type {
  BotState,
  Box,
  EntityKind,
  EntitySnapshot,
  EntityState,
  NewEntity,
  Vec3,
} from "./types"

export function entityPosition(entity: EntityState): Vec3 {
  if (entity.kind !== "obstacle") return entity.pos
  const [x, y, z, maxX, , maxZ] = entity.box
  return [(x + maxX) / 2, y, (z + maxZ) / 2]
}

function sectionKey(entity: EntityState): bigint {
  const [x, y, z] = entityPosition(entity)
  return BigInt.asIntN(
    64,
    (BigInt(Math.floor(x / 16) & 0x3fffff) << 42n) |
      (BigInt(Math.floor(z / 16) & 0x3fffff) << 20n) |
      BigInt(Math.floor(y / 16) & 0xfffff),
  )
}

function compareSection(a: bigint, b: bigint): number {
  return a < b ? -1 : a > b ? 1 : 0
}

function intersects(a: Box, b: Box): boolean {
  return a[0] < b[3] && a[3] > b[0] && a[1] < b[4] && a[4] > b[1] && a[2] < b[5] && a[5] > b[2]
}

function cloneState(entity: EntityState | BotState): EntityState | BotState {
  // Vectors and stacks are readonly; only the live hopper's slot array needs a copy.
  return entity.kind === "hopper_minecart" ? { ...entity, items: [...entity.items] } : { ...entity }
}

export class EntityStore {
  private readonly live = new Map<EntityState | BotState, { key: number; section?: bigint }>()
  private readonly sections = new Map<bigint, Set<EntityState>>()
  private nextKey = 1
  private nextIdMod4 = 1

  hasMoving(): boolean {
    for (const entity of this.live.keys()) if (entity.kind !== "obstacle") return true
    return false
  }

  has(entity: EntityState | BotState): boolean {
    return this.live.has(entity)
  }

  tickList(): (EntityState | BotState)[] {
    return [...this.live.keys()]
  }

  add(init: NewEntity | Extract<EntityState, { kind: "obstacle" }>): EntityState
  add(
    init: NewEntity | Extract<EntityState, { kind: "obstacle" }> | BotState,
  ): EntityState | BotState
  add(
    init: NewEntity | Extract<EntityState, { kind: "obstacle" }> | BotState,
  ): EntityState | BotState {
    const idMod4 = this.nextIdMod4
    this.nextIdMod4 = (idMod4 + 1) % 4
    if (init.kind === "bot") {
      this.live.set(init, { key: this.nextKey++ })
      return init
    }
    const entity: EntityState = init.kind === "obstacle" ? init : { ...init, idMod4 }
    const section = sectionKey(entity)
    this.live.set(entity, { key: this.nextKey++, section })
    this.append(section, entity)
    return entity
  }

  remove(entity: EntityState): boolean {
    const entry = this.live.get(entity)
    if (!entry) return false
    // Every live spatial entity has a section.
    this.removeFromSection(entry.section!, entity)
    this.live.delete(entity)
    return true
  }

  updateSection(entity: EntityState): void {
    const entry = this.live.get(entity)
    // Block collision callbacks can discard an item while its tick is in progress.
    if (!entry) return
    const section = sectionKey(entity)
    if (section === entry.section) return
    // Every live spatial entity has a section.
    this.removeFromSection(entry.section!, entity)
    this.append(section, entity)
    entry.section = section
  }

  query(box: Box, kinds: readonly EntityKind[]): EntityState[] {
    const minX = Math.floor((box[0] - 2) / 16)
    const minY = Math.floor((box[1] - 4) / 16)
    const minZ = Math.floor((box[2] - 2) / 16)
    const maxX = Math.floor((box[3] + 2) / 16)
    const maxY = Math.floor(box[4] / 16)
    const maxZ = Math.floor((box[5] + 2) / 16)
    const keys: bigint[] = []
    for (const key of this.sections.keys()) {
      const x = Number(key >> 42n)
      const y = Number(BigInt.asIntN(20, key))
      const z = Number(BigInt.asIntN(22, key >> 20n))
      if (x >= minX && x <= maxX && y >= minY && y <= maxY && z >= minZ && z <= maxZ) {
        keys.push(key)
      }
    }
    const result: EntityState[] = []
    // oxlint-disable-next-line unicorn/no-array-sort -- keys is an unshared local array.
    for (const key of keys.sort(compareSection)) {
      // Every key comes from the section map, which is not mutated during the query.
      for (const entity of this.sections.get(key)!) {
        if (kinds.includes(entity.kind) && intersects(box, boxOf(entity))) result.push(entity)
      }
    }
    return result
  }

  snapshots(): EntitySnapshot[] | undefined {
    if (this.sections.size === 0) return undefined
    const snapshots: EntitySnapshot[] = []
    for (const [entity, { key }] of this.live) {
      if (entity.kind === "bot") continue
      const pos = entityPosition(entity)
      snapshots.push(
        entity.kind === "item"
          ? { key, kind: entity.kind, pos, item: entity.stack }
          : { key, kind: entity.kind, pos },
      )
    }
    return snapshots
  }

  record(): Pick<CheckpointRecord, "entities" | "entitySections" | "nextIdMod4"> {
    if (this.live.size === 0 && this.nextIdMod4 === 1) return {}
    const indices = new Map<EntityState, number>()
    const entities = Array.from(this.live.keys(), (entity, index) => {
      if (entity.kind !== "bot") indices.set(entity, index)
      return cloneState(entity)
    })
    // Both maps contain every live spatial entity.
    const keys = [...this.sections.keys()]
    // oxlint-disable-next-line unicorn/no-array-sort -- keys is an unshared local array.
    keys.sort(compareSection)
    const entitySections = keys.map((key) =>
      Array.from(this.sections.get(key)!, (entity) => indices.get(entity)!),
    )
    return { entities, entitySections, nextIdMod4: this.nextIdMod4 }
  }

  restore(record: CheckpointRecord): void {
    if (record.entities === undefined) return
    // Checkpoints are internal: section lists partition the recorded spatial entities.
    const entities = record.entities.map(cloneState)
    for (const entity of entities) {
      this.live.set(entity, {
        key: this.nextKey++,
        section: entity.kind === "bot" ? undefined : sectionKey(entity),
      })
    }
    for (const indices of record.entitySections!) {
      for (const index of indices) {
        const entity = entities[index]!
        if (entity.kind !== "bot") this.append(sectionKey(entity), entity)
      }
    }
    this.nextIdMod4 = record.nextIdMod4!
  }

  private append(key: bigint, entity: EntityState): void {
    const section = this.sections.get(key)
    if (section) section.add(entity)
    else this.sections.set(key, new Set([entity]))
  }

  private removeFromSection(key: bigint, entity: EntityState): void {
    // A live entity belongs to exactly one section.
    const section = this.sections.get(key)!
    section.delete(entity)
    if (section.size === 0) this.sections.delete(key)
  }
}
