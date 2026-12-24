import type { BotSpec, Vec3 } from "../entity/types"
import { SimError } from "../errors"
import { AIR, type StateId } from "../rules"
import {
  blockTags,
  fuelTime,
  itemMaxCounts,
  MaterialField,
  MaterialFlag,
  NON_STATIC_FLAGS,
} from "../rules/materials"
import type { ItemStack, Pos } from "../wire"
import { JavaHashMap } from "../world/java"
import { type SimContext, World } from "../world/world"
import type { Blueprint, PaletteEntry } from "./litematic"
import { canonicalItemTag, type NbtCompound, nbtNumber, type NbtValue } from "./nbt"
import type { BotDecl } from "./sidecar"

/**
 * Builds the cold world for the default root: only cells inside the simulation domain are
 * imported, no lifecycle runs, and every state must be a settled one the rules can verify.
 * Blocks without rules and palette entries marked `unsupported` fail together with
 * `E_UNSUPPORTED_MECHANISM`, listed as `UnsupportedBlock[]` in `details.blocks`.
 */
export function coldWorld(
  ctx: SimContext,
  blueprint: Blueprint,
  options?: { trace?: boolean },
): World {
  const world = new World(ctx, undefined, options)
  const { min, max } = ctx.bounds
  const offset = ctx.placementOffset
  const placed: Pos[] = []
  const tileEntities = new JavaHashMap<Parameters<World["placeInventory"]>[1] | null>()
  const unsupported = new Map<string, UnsupportedBlock>()
  const loaded: Blueprint["regions"] = []
  for (const region of blueprint.regions) {
    const origin: Pos = [
      region.min[0] + offset[0],
      region.min[1] + offset[1],
      region.min[2] + offset[2],
    ]
    const lo = origin.map((c, a) => Math.max(c, min[a]!))
    const hi = origin.map((c, a) => Math.min(c + region.size[a]! - 1, max[a]!))
    if (lo.some((c, a) => c > hi[a]!)) continue
    const resolved = new Map<number, StateId | UnsupportedBlock>()
    for (let y = lo[1]!; y <= hi[1]!; y++) {
      for (let z = lo[2]!; z <= hi[2]!; z++) {
        for (let x = lo[0]!; x <= hi[0]!; x++) {
          const index = region.paletteIndex(x - origin[0], y - origin[1], z - origin[2])
          let cell = resolved.get(index)
          if (cell === undefined) {
            const entry = region.palette[index]!
            try {
              cell = resolve(ctx, entry, {
                pos: [x, y, z],
                nbtPath: `.Regions.${region.name}.BlockStatePalette[${index}]`,
              })
            } catch (error) {
              if (!(error instanceof SimError) || error.code !== "E_UNSUPPORTED_MECHANISM") {
                throw error
              }
              const block = unsupportedName(ctx, entry)
              cell = unsupported.get(block) ?? {
                block,
                count: 0,
                at: [x - offset[0], y - offset[1], z - offset[2]],
              }
              unsupported.set(block, cell)
            }
            resolved.set(index, cell)
          }
          if (typeof cell === "object") {
            cell.count++
          } else if (cell !== AIR) {
            world.place([x, y, z], cell)
            placed.push([x, y, z])
          }
        }
      }
    }
    loaded.push(region)
  }
  // Checked before entities and block entities, whose errors would hide this list.
  if (unsupported.size) {
    const blocks = [...unsupported.values()]
    const names = blocks.map(({ block }) => block).join(", ")
    throw new SimError("E_UNSUPPORTED_MECHANISM", `unsupported blocks: ${names}`, { blocks })
  }
  for (const region of loaded) {
    if (region.entities.length) {
      const entityOrigin: Pos = [
        region.position[0] + offset[0],
        region.position[1] + offset[1],
        region.position[2] + offset[2],
      ]
      for (const { nbt, nbtPath } of region.entities) placeEntity(world, entityOrigin, nbt, nbtPath)
    }
    for (const te of region.tileEntities) {
      const p: Pos = [te.pos[0] + offset[0], te.pos[1] + offset[1], te.pos[2] + offset[2]]
      if (world.cellOf(p) < 0) continue
      const type = ctx.states.typeOf(world.getState(p))
      if (type.blockEntity === null) {
        throw new SimError("E_UNSUPPORTED_MECHANISM", "block entity inside the simulation domain", {
          pos: p,
          nbtPath: te.nbtPath,
        })
      }
      if (type.blockEntity === "comparator") {
        const output = nbtNumber(te.nbt.get("OutputSignal"))
        if (output === undefined || !Number.isInteger(output) || output < 0) {
          throw new SimError(
            "E_INITIAL_STATE_INCOMPLETE",
            "comparator without a valid OutputSignal",
            {
              pos: p,
              nbtPath: te.nbtPath,
            },
          )
        }
        world.placeComparatorOutput(p, output)
        tileEntities.set(p, null)
      } else if (type.blockEntity !== "inert") {
        const expectedId = blockTags.shulkerBoxes.has(type.id) ? "minecraft:shulker_box" : type.id
        const id = te.nbt.get("id")
        const qualified = typeof id === "string" && !id.includes(":") ? `minecraft:${id}` : id
        if (qualified !== expectedId) {
          throw new SimError(
            "E_INITIAL_STATE_INCOMPLETE",
            `container requires block entity ${expectedId}`,
            {
              pos: p,
              nbtPath: `${te.nbtPath}.id`,
            },
          )
        }
        const inventory = readInventory(te.nbt, p, te.nbtPath, type.blockEntity.inventorySize)
        const { nbt } = te
        switch (type.blockEntity.ticker) {
          case "hopper":
            tileEntities.set(p, [
              "hopper",
              inventory,
              {
                cooldown: (nbtNumber(nbt.get("TransferCooldown")) ?? -1) | 0,
                lastTickTime: null,
              },
            ])
            break
          case "furnace": {
            const fuel = inventory[1]
            const duration = fuel ? fuelTime(fuel.id) : 0
            tileEntities.set(p, [
              "furnace",
              inventory,
              {
                burnTime: ((nbtNumber(nbt.get("BurnTime")) ?? 0) << 16) >> 16,
                cookTime: ((nbtNumber(nbt.get("CookTime")) ?? 0) << 16) >> 16,
                cookTimeTotal: ((nbtNumber(nbt.get("CookTimeTotal")) ?? 0) << 16) >> 16,
                fuelTime:
                  type.id === "minecraft:smoker" || type.id === "minecraft:blast_furnace"
                    ? Math.trunc(duration / 2)
                    : duration,
              },
            ])
            break
          }
          default:
            tileEntities.set(p, ["inventory", inventory])
        }
      }
    }
  }
  for (const [bot, spec] of (ctx.bots ?? []).entries()) {
    const next = spec.use.kind === "interval" ? spec.use.ticks : 1
    world.placeEntity({ kind: "bot", bot, next, cooldown: 0, done: false, wait: spec.delay })
  }
  for (const [p, data] of tileEntities) {
    if (data) world.placeInventory(p, data)
  }
  for (const p of placed) {
    const { blockEntity } = ctx.states.typeOf(world.getState(p))
    if (blockEntity && blockEntity !== "inert" && !world.hasPlacedData(p)) {
      const block = blockEntity === "comparator" ? "comparator" : "container"
      throw new SimError("E_INITIAL_STATE_INCOMPLETE", `${block} without block entity data`, {
        pos: p,
      })
    }
  }
  for (const p of placed) {
    const state = world.getState(p)
    const reason = ctx.states.typeOf(state).behavior.checkCold?.(world, p, state)
    if (reason) {
      throw new SimError("E_INITIAL_STATE_INCOMPLETE", reason, {
        pos: p,
        state: ctx.states.get(state).name,
      })
    }
  }
  return world
}

function placeEntity(world: World, origin: Pos, nbt: NbtCompound, path: string): void {
  const id = nbt.get("id")
  if (
    id !== "minecraft:item" &&
    id !== "minecraft:minecart" &&
    id !== "minecraft:hopper_minecart" &&
    id !== "minecraft:tnt" &&
    id !== "minecraft:falling_block" &&
    id !== "minecraft:boat" &&
    id !== "minecraft:chest_boat"
  ) {
    return
  }
  const [x, y, z] = entityVector(nbt.get("Pos"), `${path}.Pos`)
  const pos: Vec3 = [origin[0] + x, origin[1] + y, origin[2] + z]
  const block: Pos = [Math.floor(pos[0]), Math.floor(pos[1]), Math.floor(pos[2])]
  if (world.cellOf(block) < 0) return
  if (id === "minecraft:boat" || id === "minecraft:chest_boat") {
    const radius = 1.375 / 2
    world.placeEntity({
      kind: "obstacle",
      id,
      box: [
        pos[0] - radius,
        pos[1],
        pos[2] - radius,
        pos[0] + radius,
        pos[1] + 0.5625,
        pos[2] + radius,
      ],
    })
    return
  }

  const motion = nbt.get("Motion")
  const [vx, vy, vz] = motion === undefined ? [0, 0, 0] : entityVector(motion, `${path}.Motion`)
  const vel: Vec3 = [
    Math.abs(vx) > 10 ? 0 : vx,
    Math.abs(vy) > 10 ? 0 : vy,
    Math.abs(vz) > 10 ? 0 : vz,
  ]
  const base = {
    pos,
    vel,
    onGround: Boolean(nbtNumber(nbt.get("OnGround"))),
    fallDistance: Math.fround(finiteField(nbt.get("FallDistance"), `${path}.FallDistance`)),
    slow: null,
    supportingBlock: null,
    forceSupportUpdate: false,
    touchingWater: false,
    fireTicks: ((nbtNumber(nbt.get("Fire")) ?? 0) << 16) >> 16,
  }
  if (id === "minecraft:item") {
    const item = nbt.get("Item")
    if (item === undefined) return
    if (!(item instanceof Map)) {
      throw new SimError("E_IMPORT_FORMAT", "item stack is not a compound", {
        nbtPath: `${path}.Item`,
      })
    }
    const stack = readStack(item, block, `${path}.Item`)
    if (stack !== null) {
      const itemAge = ((nbtNumber(nbt.get("Age")) ?? 0) << 16) >> 16
      const infiniteAge = itemAge === -32768
      world.placeEntity({
        ...base,
        kind: "item",
        stack,
        health: ((nbtNumber(nbt.get("Health")) ?? 5) << 16) >> 16,
        pickupDelay: ((nbtNumber(nbt.get("PickupDelay")) ?? 0) << 16) >> 16,
        ageMod40: 0,
        infiniteAge,
        ...(world.ctx.trackItemAge && !infiniteAge && { itemAge }),
      })
    }
    return
  }
  if (id === "minecraft:tnt") {
    world.placeEntity({
      ...base,
      kind: "tnt",
      fuse: ((nbtNumber(nbt.get("Fuse")) ?? 0) << 16) >> 16,
    })
    return
  }
  if (id === "minecraft:falling_block") {
    const state = nbt.get("BlockState")
    const nbtPath = `${path}.BlockState`
    if (!(state instanceof Map)) {
      throw new SimError("E_IMPORT_FORMAT", "BlockState is not a compound", { nbtPath })
    }
    const name = state.get("Name")
    if (typeof name !== "string") {
      throw new SimError("E_IMPORT_FORMAT", "falling block has no named BlockState", { nbtPath })
    }
    if (name !== "minecraft:scaffolding") {
      throw new SimError("E_UNSUPPORTED_MECHANISM", `unsupported falling block ${name}`, {
        nbtPath,
      })
    }
    // NbtHelper#toBlockState applies supplied properties to the block's default state.
    const properties: Record<string, string> = {
      bottom: "false",
      distance: "7",
      waterlogged: "false",
    }
    const nbtProps = state.get("Properties")
    if (nbtProps !== undefined) {
      if (!(nbtProps instanceof Map)) {
        throw new SimError("E_IMPORT_FORMAT", "Properties is not a compound", { nbtPath })
      }
      for (const [key, value] of nbtProps) {
        if (!Object.hasOwn(properties, key) || typeof value !== "string") {
          throw new SimError("E_IMPORT_FORMAT", `invalid property ${key} for ${name}`, { nbtPath })
        }
        properties[key] = value
      }
    }
    world.placeEntity({
      ...base,
      kind: "falling_block",
      block: resolve(world.ctx, { name, properties }, { nbtPath }),
      time: (nbtNumber(nbt.get("Time")) ?? 0) | 0,
      dropItem: ((nbtNumber(nbt.get("DropItem")) ?? 1) & 0xff) !== 0,
    })
    return
  }

  const rotation = nbt.get("Rotation")
  if (rotation !== undefined && !Array.isArray(rotation)) {
    throw new SimError("E_IMPORT_FORMAT", "Rotation is not a list", { nbtPath: `${path}.Rotation` })
  }
  const cart = {
    ...base,
    yaw: Math.fround(Math.fround(finiteField(rotation?.[0], `${path}.Rotation[0]`)) % 360),
    yawFlipped: false,
    wobble: 0,
  }
  world.placeEntity(
    id === "minecraft:minecart"
      ? { ...cart, kind: "minecart" }
      : {
          ...cart,
          kind: "hopper_minecart",
          items: readInventory(nbt, block, path, 5),
          enabled: Boolean(nbtNumber(nbt.get("Enabled")) ?? 1),
        },
  )
}

function finiteField(value: NbtValue | undefined, path: string): number {
  const n = value === undefined ? 0 : nbtNumber(value)
  if (n === undefined || !Number.isFinite(n)) {
    throw new SimError("E_IMPORT_FORMAT", "entity number is not finite", { nbtPath: path })
  }
  return n
}

function entityVector(value: NbtValue | undefined, path: string): Vec3 {
  if (!Array.isArray(value) || value.length !== 3) {
    throw new SimError("E_IMPORT_FORMAT", "entity vector must have three components", {
      nbtPath: path,
    })
  }
  return [
    finiteField(value[0], `${path}[0]`),
    finiteField(value[1], `${path}[1]`),
    finiteField(value[2], `${path}[2]`),
  ]
}

function readInventory(
  nbt: NbtCompound,
  pos: Pos,
  nbtPath: string,
  size: number,
): (ItemStack | null)[] {
  if (nbt.has("LootTable")) {
    throw new SimError("E_INITIAL_STATE_INCOMPLETE", "container has an unresolved LootTable", {
      pos,
      nbtPath: `${nbtPath}.LootTable`,
    })
  }
  const slots = Array<ItemStack | null>(size).fill(null)
  const list = nbt.get("Items")
  if (list === undefined) return slots
  const path = `${nbtPath}.Items`
  if (!Array.isArray(list)) {
    throw new SimError("E_IMPORT_FORMAT", "Items is not a list", { pos, nbtPath: path })
  }
  for (let i = 0; i < list.length; i++) {
    const entry = list[i]
    const entryPath = `${path}[${i}]`
    if (!(entry instanceof Map)) {
      throw new SimError("E_IMPORT_FORMAT", "item stack is not a compound", {
        pos,
        nbtPath: entryPath,
      })
    }
    const slot = (nbtNumber(entry.get("Slot")) ?? 0) & 255
    if (slot >= size) continue
    slots[slot] = readStack(entry, pos, entryPath)
  }
  return slots
}

function readStack(nbt: NbtCompound, pos: Pos, path: string): ItemStack | null {
  const rawId = nbt.get("id")
  const id = typeof rawId === "string" && !rawId.includes(":") ? `minecraft:${rawId}` : rawId
  if (typeof id !== "string" || !Object.hasOwn(itemMaxCounts, id)) {
    throw new SimError("E_UNSUPPORTED_MECHANISM", `unknown item ${String(rawId)}`, {
      pos,
      nbtPath: `${path}.id`,
    })
  }
  const count = ((nbtNumber(nbt.get("Count")) ?? 0) << 24) >> 24
  const tag = nbt.get("tag")
  return count <= 0 || id === "minecraft:air"
    ? null
    : { id, count, tag: tag instanceof Map ? canonicalItemTag(tag) : null }
}

export function resolveBots(
  ctx: Pick<SimContext, "ruleset" | "states">,
  bots: ReadonlyMap<string, BotDecl>,
): BotSpec[] {
  return Array.from(bots, ([id, { stage, use, block, at, when, delay }]) => {
    const details = { pointer: `/bots/${id}/place/block` }
    const [matched, name, raw] = /^([^\s[\]=,]+)(?:\[([^\s[\]]+)\])?$/.exec(block) ?? []
    if (matched !== block || !name) {
      throw new SimError("E_INTERACTION_SCHEMA", `invalid block state ${block}`, details)
    }
    const properties: Record<string, string> = Object.create(null)
    if (raw !== undefined) {
      for (const pair of raw.split(",")) {
        const [, key, value] = /^([^=]+)=([^=]+)$/.exec(pair) ?? []
        if (!key || !value || key in properties) {
          throw new SimError("E_INTERACTION_SCHEMA", `invalid block property ${pair}`, details)
        }
        properties[key] = value
      }
    }
    const state = resolve(ctx, { name, properties }, details)
    if (!ctx.states.typeOf(state).behavior.canPlaceAt) {
      throw new SimError("E_UNSUPPORTED_MECHANISM", `bot cannot place ${name}`, details)
    }
    return { id, stage, use, state, at, when, delay }
  })
}

/**
 * A block the rules cannot simulate; `at` is its first cell in blueprint coordinates. `block`
 * includes the state when the rules support the block in other states.
 */
export interface UnsupportedBlock {
  block: string
  count: number
  at: Pos
}

function unsupportedName({ ruleset }: Pick<SimContext, "ruleset">, entry: PaletteEntry): string {
  if (!ruleset.type(entry.name)) return entry.name
  const state = Object.entries(entry.properties).map(([key, value]) => `${key}=${value}`)
  return `${entry.name}[${state.join(",")}]`
}

function resolve(
  ctx: Pick<SimContext, "ruleset" | "states">,
  entry: PaletteEntry,
  details: Record<string, unknown>,
): StateId {
  const { properties, unsupported } = entry
  if (unsupported) throw new SimError("E_UNSUPPORTED_MECHANISM", unsupported, details)
  const type = ctx.ruleset.type(entry.name)
  if (!type) {
    throw new SimError("E_UNSUPPORTED_MECHANISM", `unsupported block ${entry.name}`, details)
  }
  for (const [key, value] of Object.entries(properties)) {
    if (!type.properties[key]?.includes(value)) {
      throw new SimError(
        "E_IMPORT_FORMAT",
        `invalid property ${key}=${value} for ${entry.name}`,
        details,
      )
    }
  }
  // `NbtHelper#toBlockState`: properties the save lacks keep the default state's values.
  const defaults = ctx.states.get(ctx.states.defaultState(type)).props
  const state = ctx.states.intern(type, { ...defaults, ...properties })
  const flags = ctx.states.get(state).material[MaterialField.flags]
  if (type.automatic && flags & NON_STATIC_FLAGS) {
    throw new SimError(
      "E_UNSUPPORTED_MECHANISM",
      `unsupported state ${ctx.states.get(state).name}`,
      details,
    )
  }
  return flags & MaterialFlag.air ? AIR : state
}
