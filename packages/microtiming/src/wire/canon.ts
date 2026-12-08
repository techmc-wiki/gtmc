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

function encode(value: unknown): string {
  if (value === null) return "null"
  switch (typeof value) {
    case "boolean":
      return value ? "true" : "false"
    case "string":
      return JSON.stringify(value)
    case "number":
      if (!Number.isFinite(value) || (Number.isInteger(value) && !Number.isSafeInteger(value))) {
        throw new RangeError(`non-canonical number ${value}`)
      }
      return Object.is(value, -0) ? "0" : String(value)
    case "object": {
      if (Array.isArray(value)) return `[${value.map(encode).join(",")}]`
      const record = value as Record<string, unknown>
      const parts: string[] = []
      for (const key of Object.keys(record).toSorted()) {
        const member = record[key]
        if (member !== undefined) parts.push(`${JSON.stringify(key)}:${encode(member)}`)
      }
      return `{${parts.join(",")}}`
    }
    default:
      throw new TypeError(`cannot encode ${typeof value}`)
  }
}
