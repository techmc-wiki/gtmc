import { gzipSync } from "node:zlib"

type Pos = [number, number, number]

type ItemNbtValue =
  | number
  | string
  | { byte: number }
  | { float: number }
  | { double: number }
  | { compound: ItemNbt }
interface ItemNbt {
  [key: string]: ItemNbtValue
}
/** `Count` and `tag` up to 1.20.4, `count` and `components` since 1.20.5. */
interface FixtureItem {
  Slot: number
  id: string
  Count?: number
  tag?: ItemNbt
  count?: number
  components?: ItemNbt
}
export type FixtureTileData = Record<string, number | string | undefined | FixtureItem[]>

export interface FixtureRegion {
  name?: string
  position: Pos
  size: Pos
  palette: string[]
  /** Palette index at region-local `(x, y, z)` of the normalized (positive) box. */
  block(x: number, y: number, z: number): number
  pendingTicks?: number
  /** Block entities at region-local positions; numbers are written as NBT ints. */
  tileEntities?: { pos: Pos; data: FixtureTileData }[]
}

class NbtWriter {
  private readonly out: number[] = []
  u8(v: number) {
    this.out.push(v & 0xff)
  }
  i16(v: number) {
    this.u8(v >> 8)
    this.u8(v)
  }
  i32(v: number) {
    for (const shift of [24, 16, 8, 0]) this.u8(v >>> shift)
  }
  str(s: string) {
    const bytes: number[] = []
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i)
      if (c > 0 && c < 0x80) bytes.push(c)
      else if (c < 0x800) bytes.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f))
      else bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f))
    }
    this.i16(bytes.length)
    for (const b of bytes) this.u8(b)
  }
  head(type: number, name: string) {
    this.u8(type)
    this.str(name)
  }
  byte(name: string, v: number) {
    this.head(1, name)
    this.u8(v)
  }
  int(name: string, v: number) {
    this.head(3, name)
    this.i32(v)
  }
  floating(name: string, type: 5 | 6, v: number) {
    this.head(type, name)
    const bytes = new ArrayBuffer(type === 5 ? 4 : 8)
    const view = new DataView(bytes)
    if (type === 5) view.setFloat32(0, v)
    else view.setFloat64(0, v)
    for (const b of new Uint8Array(bytes)) this.u8(b)
  }
  string(name: string, v: string) {
    this.head(8, name)
    this.str(v)
  }
  compound(name: string, body: () => void) {
    this.head(10, name)
    body()
    this.u8(0)
  }
  itemNbt(name: string, nbt: ItemNbt): void {
    this.compound(name, () => {
      for (const [key, value] of Object.entries(nbt)) {
        if (typeof value === "string") this.string(key, value)
        else if (typeof value === "number") this.int(key, value)
        else if ("byte" in value) this.byte(key, value.byte)
        else if ("float" in value) this.floating(key, 5, value.float)
        else if ("double" in value) this.floating(key, 6, value.double)
        else this.itemNbt(key, value.compound)
      }
    })
  }
  vec(name: string, p: Pos) {
    this.compound(name, () => {
      this.int("x", p[0])
      this.int("y", p[1])
      this.int("z", p[2])
    })
  }
  compoundList(name: string, items: (() => void)[]) {
    this.head(9, name)
    this.u8(10)
    this.i32(items.length)
    for (const item of items) {
      item()
      this.u8(0)
    }
  }
  longArray(name: string, words: Int32Array) {
    this.head(12, name)
    this.i32(words.length / 2)
    for (const w of words) this.i32(w)
  }
  bytes() {
    return Uint8Array.from(this.out)
  }
}

function parseState(state: string): [string, Record<string, string>] {
  const m = /^([^[]+)(?:\[(.*)\])?$/.exec(state)!
  return [m[1]!, Object.fromEntries((m[2] ? m[2].split(",") : []).map((kv) => kv.split("=")))]
}

/** Writes a gzip'd Litematica schematic (format 6, data version 3465 by default). */
export function litematic(
  regions: FixtureRegion[],
  opts: { dataVersion?: number; version?: number } = {},
): Uint8Array {
  const w = new NbtWriter()
  w.compound("", () => {
    w.int("Version", opts.version ?? 6)
    w.int("MinecraftDataVersion", opts.dataVersion ?? 3465)
    w.compound("Metadata", () => w.string("Name", "fixture"))
    w.compound("Regions", () => {
      regions.forEach((r, i) => {
        w.compound(r.name ?? `r${i}`, () => {
          w.vec("Position", r.position)
          w.vec("Size", r.size)
          w.compoundList(
            "BlockStatePalette",
            r.palette.map((state) => () => {
              const [name, props] = parseState(state)
              w.string("Name", name)
              if (Object.keys(props).length) {
                w.compound("Properties", () =>
                  Object.entries(props).forEach(([k, v]) => w.string(k, v)),
                )
              }
            }),
          )
          const [sx, sy, sz] = r.size.map(Math.abs) as Pos
          const bits = Math.max(2, 32 - Math.clz32(r.palette.length - 1))
          const words = new Int32Array(Math.ceil((sx * sy * sz * bits) / 64) * 2)
          for (let y = 0; y < sy; y++) {
            for (let z = 0; z < sz; z++) {
              for (let x = 0; x < sx; x++) {
                const value = r.block(x, y, z)
                const start = (y * sx * sz + z * sx + x) * bits
                for (let j = 0; j < bits; j++) {
                  if (!((value >> j) & 1)) continue
                  const q = start + j
                  const word = Math.floor(q / 64) * 2 + (q % 64 < 32 ? 1 : 0)
                  words[word]! |= 1 << (q % 32)
                }
              }
            }
          }
          w.longArray("BlockStates", words)
          w.compoundList(
            "TileEntities",
            (r.tileEntities ?? []).map((te) => () => {
              ;["x", "y", "z"].forEach((k, a) => w.int(k, te.pos[a]!))
              if (!Object.hasOwn(te.data, "id")) {
                const block = r.palette[r.block(...te.pos)]!.split("[", 1)[0]!
                w.string("id", block.endsWith("_shulker_box") ? "minecraft:shulker_box" : block)
              }
              for (const [k, v] of Object.entries(te.data)) {
                if (typeof v === "number") w.int(k, v)
                else if (typeof v === "string") w.string(k, v)
                else if (v !== undefined) {
                  w.compoundList(
                    k,
                    v.map((item) => () => {
                      w.byte("Slot", item.Slot)
                      w.string("id", item.id)
                      if (item.Count !== undefined) w.byte("Count", item.Count)
                      if (item.tag) w.itemNbt("tag", item.tag)
                      if (item.count !== undefined) w.int("count", item.count)
                      if (item.components) w.itemNbt("components", item.components)
                    }),
                  )
                }
              }
            }),
          )
          w.compoundList(
            "PendingBlockTicks",
            Array.from({ length: r.pendingTicks ?? 0 }, () => () => w.int("Time", 1)),
          )
          w.compoundList("Entities", [])
        })
      })
    })
  })
  return gzipSync(w.bytes())
}

export const json = (value: unknown) => new TextEncoder().encode(JSON.stringify(value))
