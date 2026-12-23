import { SimError } from "../errors"

export const pointerKey = (key: string) => key.replaceAll("~", "~0").replaceAll("/", "~1")

/** JSON parser that rejects duplicate keys, which `JSON.parse` silently collapses. */
export function parseStrictJson(text: string, file?: string): unknown {
  let at = 0
  function bad(message: string, pointer?: string): never {
    throw new SimError(
      "E_INTERACTION_JSON",
      `${file ? `${file} file: ` : ""}${message} at offset ${at}`,
      pointer ? { pointer } : {},
    )
  }
  const ws = () => {
    while (at < text.length && " \t\n\r".includes(text[at]!)) at++
  }
  const value = (pointer: string): unknown => {
    ws()
    const c = text[at]
    if (c === "{") {
      at++
      const out: Record<string, unknown> = Object.create(null)
      ws()
      if (text[at] === "}") return (at++, out)
      for (;;) {
        ws()
        if (text[at] !== '"') bad("expected key")
        const key = string()
        const child = `${pointer}/${pointerKey(key)}`
        if (Object.hasOwn(out, key)) bad(`duplicate key "${key}"`, child)
        ws()
        if (text[at++] !== ":") bad("expected ':'")
        out[key] = value(child)
        ws()
        const sep = text[at++]
        if (sep === "}") return out
        if (sep !== ",") bad("expected ',' or '}'")
      }
    }
    if (c === "[") {
      at++
      const out: unknown[] = []
      ws()
      if (text[at] === "]") return (at++, out)
      for (;;) {
        out.push(value(`${pointer}/${out.length}`))
        ws()
        const sep = text[at++]
        if (sep === "]") return out
        if (sep !== ",") bad("expected ',' or ']'")
      }
    }
    if (c === '"') return string()
    const literal = /^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/.exec(
      text.slice(at, at + 64),
    )
    if (!literal) return bad("unexpected token")
    at += literal[0].length
    return JSON.parse(literal[0])
  }
  const string = (): string => {
    const start = at++
    while (at < text.length && text[at] !== '"') {
      if (text[at] === "\\") at++
      at++
    }
    if (at >= text.length) bad("unterminated string")
    at++
    try {
      return JSON.parse(text.slice(start, at)) as string
    } catch {
      return bad("invalid string")
    }
  }
  const result = value("")
  ws()
  if (at !== text.length) bad("trailing characters")
  return result
}
