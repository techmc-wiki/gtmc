import { BlockState, Identifier } from "deepslate/core"

import { PonderError } from "../errors"

export interface BlockInfo {
  properties: Record<string, string[]>
  defaults: Record<string, string>
  flags: {
    opaque: boolean
    semiTransparent: boolean
    selfCulling: boolean
  }
  particleTexture: string | null
}

export interface BlockRegistry {
  getBlock(name: string): BlockInfo | null
}

export type BlockStateLike = string | PonderBlockState

export const AIR_BLOCKS: ReadonlySet<string> = new Set([
  "minecraft:air",
  "minecraft:cave_air",
  "minecraft:void_air",
  "minecraft:structure_void",
])

export interface ParseBlockStateOptions {
  allowUnknown?: boolean
}

/**
 * Parsed block state with the block's defaults already applied.
 *
 * Instances are immutable; `with` returns a new state so instructions can
 * derive variants without mutating the scene template.
 */
export class PonderBlockState {
  readonly name: string
  readonly properties: Readonly<Record<string, string>>
  readonly unknown: boolean

  constructor(name: string, properties: Readonly<Record<string, string>> = {}, unknown = false) {
    this.name = name
    this.properties = { ...properties }
    this.unknown = unknown
  }

  with(property: string, value: string | number | boolean): PonderBlockState {
    return new PonderBlockState(
      this.name,
      { ...this.properties, [property]: String(value) },
      this.unknown,
    )
  }

  get(property: string): string | undefined {
    return this.properties[property]
  }

  equals(other: PonderBlockState): boolean {
    if (this.name !== other.name) return false
    const keys = Object.keys(this.properties)
    if (keys.length !== Object.keys(other.properties).length) return false
    return keys.every((key) => this.properties[key] === other.properties[key])
  }

  toString(): string {
    const entries = Object.entries(this.properties)
    if (entries.length === 0) return this.name
    return `${this.name}[${entries.map(([key, value]) => `${key}=${value}`).join(",")}]`
  }

  toDeepslate(): BlockState {
    return new BlockState(Identifier.parse(this.name), { ...this.properties })
  }
}

/**
 * Parse `[namespace:]name[key=value,...]`, filling in the block's defaults.
 *
 * Authoring mistakes are reported here rather than during meshing, so a typo
 * points at the scene script that contains it.
 */
export function parseBlockState(
  input: BlockStateLike,
  registry: BlockRegistry,
  options: ParseBlockStateOptions = {},
): PonderBlockState {
  if (input instanceof PonderBlockState) {
    validateBlockState(input, registry, options)
    return input
  }

  const source = input.trim()
  const bracket = source.indexOf("[")
  const idPart = bracket === -1 ? source : source.slice(0, bracket).trim()
  if (idPart.length === 0) throw new PonderError(`Invalid block state '${input}'`)

  let propertiesPart: string | null = null
  if (bracket !== -1) {
    if (!source.endsWith("]")) throw new PonderError(`Invalid block state '${input}'`)
    propertiesPart = source.slice(bracket + 1, -1)
  }

  const id = idPart.includes(":") ? idPart : `minecraft:${idPart}`
  const namespace = id.slice(0, id.indexOf(":"))
  if (namespace !== "minecraft") {
    throw new PonderError(`Only vanilla blocks are supported: '${id}'`)
  }

  const provided = parseProperties(propertiesPart, input)
  const info = registry.getBlock(id)

  if (info === null) {
    if (!options.allowUnknown) throw new PonderError(`Unknown block '${id}'`)
    const properties: Record<string, string> = {}
    for (const [key, value] of provided) properties[key] = value
    return new PonderBlockState(id, properties, true)
  }

  const properties: Record<string, string> = { ...info.defaults }
  for (const [key, value] of provided) {
    const allowed = info.properties[key]
    if (allowed === undefined) {
      throw new PonderError(`Unknown property '${key}' for block '${id}'`)
    }
    if (!allowed.includes(value)) {
      throw new PonderError(`Invalid value '${value}' for property '${key}' of '${id}'`)
    }
    properties[key] = value
  }

  return new PonderBlockState(id, properties)
}

function validateBlockState(
  state: PonderBlockState,
  registry: BlockRegistry,
  options: ParseBlockStateOptions,
): void {
  const info = registry.getBlock(state.name)
  if (info === null) {
    if (!options.allowUnknown) throw new PonderError(`Unknown block '${state.name}'`)
    return
  }

  for (const [key, value] of Object.entries(state.properties)) {
    const allowed = info.properties[key]
    if (allowed === undefined) {
      throw new PonderError(`Unknown property '${key}' for block '${state.name}'`)
    }
    if (!allowed.includes(value)) {
      throw new PonderError(`Invalid value '${value}' for property '${key}' of '${state.name}'`)
    }
  }
}

function parseProperties(source: string | null, input: string): [string, string][] {
  if (source === null || source.trim().length === 0) return []

  const properties: [string, string][] = []
  for (const entry of source.split(",")) {
    const separator = entry.indexOf("=")
    if (separator === -1) throw new PonderError(`Invalid block state '${input}'`)
    const key = entry.slice(0, separator).trim()
    const value = entry.slice(separator + 1).trim()
    if (key.length === 0 || value.length === 0) {
      throw new PonderError(`Invalid block state '${input}'`)
    }
    properties.push([key, value])
  }
  return properties
}
