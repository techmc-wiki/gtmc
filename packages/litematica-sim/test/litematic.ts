import { gzipSync } from "node:zlib"

type Pos = [number, number, number]

export interface FixtureRegion {
  name?: string
  position: Pos
  size: Pos
  palette: string[]
  /** Palette index at region-local `(x, y, z)` of the normalized (positive) box. */
  block(x: number, y: number, z: number): number
  pendingTicks?: number
  /** Block entities at region-local positions; numbers are written as NBT ints. */
  tileEntities?: { pos: Pos; data: Record<string, number | string> }[]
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
    const bytes = new TextEncoder().encode(s)
    this.i16(bytes.length)
    for (const b of bytes) this.u8(b)
  }
  head(type: number, name: string) {
    this.u8(type)
    this.str(name)
  }
  int(name: string, v: number) {
    this.head(3, name)
    this.i32(v)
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
  opts: { dataVersion?: number } = {},
): Uint8Array {
  const w = new NbtWriter()
  w.compound("", () => {
    w.int("Version", 6)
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
              for (const [k, v] of Object.entries(te.data)) {
                if (typeof v === "number") w.int(k, v)
                else w.string(k, v)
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
