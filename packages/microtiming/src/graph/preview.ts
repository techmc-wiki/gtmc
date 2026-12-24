import { decodeLitematic, type PaletteEntry } from "../import/litematic"
import { createRuleset, StateTable } from "../rules"
import { type Change, comparePos, type Pos } from "../wire"
import { type Bounds, blueprintBounds, type FoundAction } from "./init"

/** What the editor draws before anything runs. Positions are schematic coordinates. */
export interface Preview {
  bounds: Bounds
  /** Every non-air block, including unsupported ones, in (x, y, z) order. */
  cells: Change[]
  /** Clickable types in init's scan order (y, z, x), with doors at their lower half. */
  actions: Omit<FoundAction, "id">[]
}

function resolve(states: StateTable, { name, properties }: PaletteEntry) {
  if (name === "minecraft:air" || name === "minecraft:cave_air" || name === "minecraft:void_air") {
    return null
  }
  const type = states.ruleset.type(name)
  const props = Object.entries(properties)
  let state = name
  if (
    type &&
    props.every(
      ([key, value]) =>
        Object.hasOwn(type.properties, key) && type.properties[key]?.includes(value),
    )
  ) {
    const defaults = states.get(states.defaultState(type)).props
    state = states.get(states.intern(type, { ...defaults, ...properties })).name
  } else if (props.length) {
    const keys = Object.keys(properties).toSorted()
    state = `${name}[${keys.map((key) => `${key}=${properties[key]}`).join(",")}]`
  }
  const action = type?.action ?? null
  return { state, action: action === "door" && properties.half === "upper" ? null : action }
}

export function preview(blueprint: Uint8Array): Preview {
  const decoded = decodeLitematic(blueprint)
  const bounds = blueprintBounds(decoded)
  const states = new StateTable(createRuleset())
  const cells: Change[] = []
  const actions: Preview["actions"] = []
  for (const { min, size, palette, paletteIndex } of decoded.regions) {
    const entries = palette.map((entry) => resolve(states, entry))
    for (let x = 0; x < size[0]; x++) {
      for (let y = 0; y < size[1]; y++) {
        for (let z = 0; z < size[2]; z++) {
          const entry = entries[paletteIndex(x, y, z)]
          if (!entry) continue
          const pos: Pos = [min[0] + x, min[1] + y, min[2] + z]
          cells.push({ pos, state: entry.state })
          if (entry.action) actions.push({ type: entry.action, at: pos, state: entry.state })
        }
      }
    }
  }
  if (decoded.regions.length > 1) cells.sort((a, b) => comparePos(a.pos, b.pos))
  actions.sort((a, b) => a.at[1] - b.at[1] || a.at[2] - b.at[2] || a.at[0] - b.at[0])
  return { bounds, cells, actions }
}
