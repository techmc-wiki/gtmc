import { SimError } from "../errors"

/** A Java `long` kept as two signed 32-bit halves; nothing here needs its numeric value. */
export type NbtLong = { readonly hi: number; readonly lo: number }
/** `TAG_Long_Array` as interleaved `[hi0, lo0, hi1, lo1, ...]` words. */
export type NbtLongArray = { readonly words: Int32Array }
export type NbtCompound = Map<string, NbtValue>
export type NbtValue =
  | number
  | string
  | NbtLong
  | NbtLongArray
  | Int8Array
  | Int32Array
  | NbtValue[]
  | NbtCompound

const MAX_DEPTH = 512
const utf8 = new TextDecoder("utf-8")

/** Parses an uncompressed, big-endian NBT document with a named root compound. */
export function readNbt(bytes: Uint8Array): NbtCompound {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let at = 0

  const need = (n: number, path: string) => {
    if (n < 0 || at + n > bytes.length) {
      throw new SimError("E_IMPORT_FORMAT", "truncated NBT", { nbtPath: path })
    }
  }
  const u8 = (p: string) => (need(1, p), view.getUint8(at++))
  const i16 = (p: string) => (need(2, p), (at += 2), view.getInt16(at - 2))
  const u16 = (p: string) => (need(2, p), (at += 2), view.getUint16(at - 2))
  const i32 = (p: string) => (need(4, p), (at += 4), view.getInt32(at - 4))
  const string = (p: string) => {
    const length = u16(p)
    need(length, p)
    at += length
    return utf8.decode(bytes.subarray(at - length, at))
  }
  const length = (p: string, width: number) => {
    const n = i32(p)
    need(n * width, p)
    return n
  }

  const payload = (type: number, path: string, depth: number): NbtValue => {
    if (depth > MAX_DEPTH) {
      throw new SimError("E_IMPORT_FORMAT", "NBT nested too deeply", { nbtPath: path })
    }
    switch (type) {
      case 1:
        need(1, path)
        return view.getInt8(at++)
      case 2:
        return i16(path)
      case 3:
        return i32(path)
      case 4:
        return { hi: i32(path), lo: i32(path) }
      case 5:
        need(4, path)
        return ((at += 4), view.getFloat32(at - 4))
      case 6:
        need(8, path)
        return ((at += 8), view.getFloat64(at - 8))
      case 7: {
        const n = length(path, 1)
        at += n
        return new Int8Array(bytes.slice(at - n, at).buffer)
      }
      case 8:
        return string(path)
      case 9: {
        const itemType = u8(path)
        const n = length(path, 0)
        if (n > 0 && itemType === 0) {
          throw new SimError("E_IMPORT_FORMAT", "list of TAG_End", { nbtPath: path })
        }
        // Every non-empty payload takes at least one byte, so this bounds the allocation.
        need(n, path)
        const list: NbtValue[] = []
        for (let i = 0; i < n; i++) list.push(payload(itemType, `${path}[${i}]`, depth + 1))
        return list
      }
      case 10: {
        const compound: NbtCompound = new Map()
        for (;;) {
          const tag = u8(path)
          if (tag === 0) return compound
          const name = string(path)
          compound.set(name, payload(tag, `${path}.${name}`, depth + 1))
        }
      }
      case 11:
      case 12: {
        const longs = type === 12
        const n = length(path, longs ? 8 : 4)
        const words = new Int32Array(longs ? n * 2 : n)
        for (let i = 0; i < words.length; i++) words[i] = i32(path)
        return longs ? { words } : words
      }
      default:
        throw new SimError("E_IMPORT_FORMAT", `unknown NBT tag ${type}`, { nbtPath: path })
    }
  }

  if (u8("") !== 10) throw new SimError("E_IMPORT_FORMAT", "NBT root is not a compound")
  string("")
  const root = payload(10, "", 0) as NbtCompound
  if (at !== bytes.length) throw new SimError("E_IMPORT_FORMAT", "trailing bytes after NBT root")
  return root
}
