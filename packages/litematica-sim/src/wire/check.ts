// Minimal structural validators for the decoder. Every object checker rejects unknown keys.

export class ArtifactInvalidError extends Error {
  readonly code = "E_ARTIFACT_INVALID"
  constructor(
    readonly path: string,
    message: string,
  ) {
    super(`${path || "/"}: ${message}`)
  }
}

export type Check<T> = (value: unknown, path: string) => T

export function fail(path: string, message: string): never {
  throw new ArtifactInvalidError(path, message)
}

export const str: Check<string> = (v, p) => (typeof v === "string" ? v : fail(p, "expected string"))
export const bool: Check<boolean> = (v, p) =>
  typeof v === "boolean" ? v : fail(p, "expected boolean")

export function int(min = Number.MIN_SAFE_INTEGER, max = Number.MAX_SAFE_INTEGER): Check<number> {
  return (v, p) =>
    typeof v === "number" && Number.isSafeInteger(v) && v >= min && v <= max
      ? v
      : fail(p, `expected integer in [${min}, ${max}]`)
}

export const i32 = int(-0x80000000, 0x7fffffff)
export const nonNegative = int(0)

export function lit<const T extends readonly (string | number | boolean)[]>(
  ...values: T
): Check<T[number]> {
  return (v, p) =>
    values.includes(v as T[number])
      ? (v as T[number])
      : fail(p, `expected one of ${values.join("|")}`)
}

export function nullable<T>(check: Check<T>): Check<T | null> {
  return (v, p) => (v === null ? null : check(v, p))
}

export function arr<T>(check: Check<T>): Check<T[]> {
  return (v, p) =>
    Array.isArray(v) ? v.map((x, i) => check(x, `${p}/${i}`)) : fail(p, "expected array")
}

export function tuple<T extends unknown[]>(...checks: { [K in keyof T]: Check<T[K]> }): Check<T> {
  return (v, p) => {
    if (!Array.isArray(v) || v.length !== checks.length) fail(p, `expected ${checks.length}-tuple`)
    return checks.map((check, i) => check(v[i], `${p}/${i}`)) as T
  }
}

type Shape = Record<string, Check<unknown>>
type Out<S extends Shape> = { [K in keyof S]: ReturnType<S[K]> }

export function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v)
}

/** Object with required keys `req` and optional keys `opt`; optional keys may not be `null`. */
export function obj<R extends Shape, O extends Shape = {}>(
  req: R,
  opt?: O,
): Check<Out<R> & Partial<Out<O>>> {
  return (v, p) => {
    if (!isRecord(v)) fail(p, "expected object")
    const out: Record<string, unknown> = {}
    for (const key of Object.keys(v)) {
      if (!(key in req) && !(opt && key in opt)) fail(`${p}/${key}`, "unknown field")
    }
    for (const [key, check] of Object.entries(req)) {
      if (!(key in v)) fail(`${p}/${key}`, "missing field")
      out[key] = check(v[key], `${p}/${key}`)
    }
    for (const [key, check] of Object.entries(opt ?? {})) {
      if (key in v) out[key] = check(v[key], `${p}/${key}`)
    }
    return out as Out<R> & Partial<Out<O>>
  }
}

export function record<T>(key: Check<string>, value: Check<T>): Check<Record<string, T>> {
  return (v, p) => {
    if (!isRecord(v)) fail(p, "expected object")
    const out: Record<string, T> = {}
    for (const [k, x] of Object.entries(v)) out[key(k, `${p}/${k}`)] = value(x, `${p}/${k}`)
    return out
  }
}

export function pattern(re: RegExp, what: string): Check<string> {
  return (v, p) => (typeof v === "string" && re.test(v) ? v : fail(p, `expected ${what}`))
}

/** Lexicographic `(x, y, z)` comparison used by snapshots and deltas. */
export function comparePos(a: readonly number[], b: readonly number[]): number {
  return a[0]! - b[0]! || a[1]! - b[1]! || a[2]! - b[2]!
}
