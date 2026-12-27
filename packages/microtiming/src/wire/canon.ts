/**
 * Canonical JSON: keys sorted by code unit (all keys are ASCII, so this is byte order), no
 * whitespace, one trailing LF. `undefined` object members are omitted, which is how optional
 * wire fields stay absent instead of becoming `null`.
 */
export function canonicalJson(value: unknown): string {
  return encode(value) + "\n"
}

const encoder = new TextEncoder()

export function canonicalBytes(value: unknown): Uint8Array {
  return encoder.encode(canonicalJson(value))
}

/** Printable ASCII without `"` and `\\`: `JSON.stringify` only adds the quotes. */
const PLAIN = /^[\x20\x21\x23-\x5b\x5d-\x7e]*$/

/** Objects with the same keys in the same insertion order share one sorted order. */
interface Shape {
  keys: string[]
  sorted: string[]
  /** `"key":` for each entry of `sorted`. */
  heads: string[]
}

/** Shapes by first key. Records keyed by hash or position add entries forever, hence the limit. */
const shapes = new Map<string, Shape[]>()
const SHAPE_LIMIT = 1024
let shapeCount = 0

function shapeOf(keys: string[]): Shape {
  const known = shapes.get(keys[0]!)
  const found = known?.find(
    (shape) => shape.keys.length === keys.length && shape.keys.every((key, i) => key === keys[i]),
  )
  if (found) return found
  const sorted = keys.toSorted()
  const shape = { keys, sorted, heads: sorted.map((key) => `${JSON.stringify(key)}:`) }
  if (shapeCount === SHAPE_LIMIT) {
    shapes.clear()
    shapeCount = 0
  }
  shapeCount++
  const list = shapes.get(keys[0]!)
  if (list) list.push(shape)
  else shapes.set(keys[0]!, [shape])
  return shape
}

function encode(value: unknown): string {
  if (value === null) return "null"
  switch (typeof value) {
    case "boolean":
      return value ? "true" : "false"
    case "string":
      return PLAIN.test(value) ? `"${value}"` : JSON.stringify(value)
    case "number":
      if (!Number.isFinite(value) || (Number.isInteger(value) && !Number.isSafeInteger(value))) {
        throw new RangeError(`non-canonical number ${value}`)
      }
      return String(value)
    case "object": {
      if (Array.isArray(value)) {
        if (value.length === 0) return "[]"
        let out = `[${encode(value[0])}`
        for (let i = 1; i < value.length; i++) out += `,${encode(value[i])}`
        return `${out}]`
      }
      const record = value as Record<string, unknown>
      const keys = Object.keys(record)
      if (keys.length === 0) return "{}"
      const { sorted, heads } = shapeOf(keys)
      let out = ""
      for (let i = 0; i < sorted.length; i++) {
        const member = record[sorted[i]!]
        if (member !== undefined) out += `${out ? "," : "{"}${heads[i]}${encode(member)}`
      }
      return out ? `${out}}` : "{}"
    }
    default:
      throw new TypeError(`cannot encode ${typeof value}`)
  }
}
