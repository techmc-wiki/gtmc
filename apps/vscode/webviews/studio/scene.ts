import { type Blueprint, blueprintBounds, type CheckpointRecord } from "@gtmc/microtiming/live"
import type { Change, Pos } from "@gtmc/microtiming/wire"
import * as l10n from "@vscode/l10n"

import { blockName } from "./document"
import type { Box as Bounds, Mark, PickRequest } from "./picture"
import type { TexturedPicture, Textures } from "./textures"
import { button, el, hint, tools } from "./ui"

// Positions in the editor are always blueprint coordinates, including after a live update.
export function local([x, y, z]: Pos, offset: Pos): Pos {
  return [x - offset[0], y - offset[1], z - offset[2]]
}

type Box = [x: number, y: number, z: number, width: number, height: number, depth: number]
const cube: Box = [0, 0, 0, 1, 1, 1]

function shape(id: string, props: Record<string, string>): Box {
  if (id === "lever" || id.endsWith("_button")) {
    const h = id === "lever" ? 0.55 : props.powered === "true" ? 0.1 : 0.22
    if (props.face === "floor") return [0.22, 0, 0.22, 0.56, h, 0.56]
    if (props.face === "ceiling") return [0.22, 1 - h, 0.22, 0.56, h, 0.56]
    if (props.facing === "east" || props.facing === "west") {
      return [props.facing === "east" ? 0 : 1 - h, 0.28, 0.22, h, 0.44, 0.56]
    }
    return [0.22, 0.28, props.facing === "south" ? 0 : 1 - h, 0.56, 0.44, h]
  }
  if (id === "redstone_wire") {
    const x = props.west === "none" ? 0.36 : 0
    const z = props.north === "none" ? 0.36 : 0
    return [
      x,
      0,
      z,
      (props.east === "none" ? 0.64 : 1) - x,
      0.06,
      (props.south === "none" ? 0.64 : 1) - z,
    ]
  }
  if (id === "repeater" || id === "comparator") return [0, 0, 0, 1, 0.2, 1]
  if (id.endsWith("torch")) return [0.38, 0, 0.38, 0.24, 0.72, 0.24]
  if (id.endsWith("_slab") && props.type !== "double") {
    return [0, props.type === "top" ? 0.5 : 0, 0, 1, 0.5, 1]
  }
  return cube
}

function color(id: string, props: Record<string, string>): number {
  if (props.lit === "true") return 0xffca57
  if (props.powered === "true" || Number(props.power) > 0 || id === "redstone_block") {
    return 0xff424f
  }
  if (props.open === "true" || props.extended === "true") return 0x54d8c0
  if (id === "lever") return 0xffad55
  if (id.endsWith("_button")) return 0x53d0f9
  if (id.includes("redstone")) return 0x963641
  if (id === "repeater" || id === "comparator") return 0xe0b5bd
  if (id.includes("piston") || id === "slime_block") return 0x88bd74
  if (id === "honey_block" || id.includes("wood") || id.endsWith("planks")) return 0xcb9256
  if (id.includes("glass") || id === "water") return 0x6fb1ca
  if (id.includes("iron") || id.includes("quartz")) return 0xd5dce2
  if (id.includes("hopper") || id.includes("obsidian")) return 0x635e76
  return 0x94a3b7
}

type Tile = { name: string; state: string; box: Box; shades: string[] }

function createTile(state: string): Tile {
  const [name, data] = state.split("[")
  const id = name.replace(/^minecraft:/, "")
  const props: Record<string, string> = data
    ? Object.fromEntries(
        data
          .slice(0, -1)
          .split(",")
          .map((pair) => pair.split("=")),
      )
    : {}
  const rgb = color(id, props)
  const shades = [0.68, 1, 0.84].map(
    (k) => `rgb(${(rgb >> 16) * k} ${((rgb >> 8) & 255) * k} ${(rgb & 255) * k})`,
  )
  return { name, state, box: shape(id, props), shades }
}

type Block = { id: number; pos: Pos; tile: Tile }

/** A cell of the scene as a copy of it needs it. An empty cell has no state. */
export interface Cell {
  /** Tells the regions apart, which may be too distant for one bounding volume. */
  region: number
  pos: Pos
  state?: string
}

// One dense array per region, not one bounding volume across potentially distant regions.
class Region {
  readonly cells: (Tile | undefined)[] = []

  constructor(
    /** ID of the first cell. Cell IDs are unique across the scene and do not change. */
    readonly first: number,
    readonly min: Pos,
    readonly size: Pos,
  ) {
    this.cells.length = size[0] * size[1] * size[2]
  }

  index([x, y, z]: Pos) {
    const [sx, sy, sz] = this.size
    x -= this.min[0]
    y -= this.min[1]
    z -= this.min[2]
    if (x < 0 || y < 0 || z < 0 || x >= sx || y >= sy || z >= sz) return -1
    return (y * sz + z) * sx + x
  }

  /** The inverse of `index`. */
  position(index: number): Pos {
    const [sx, , sz] = this.size
    const [mx, my, mz] = this.min
    const row = Math.floor(index / sx)
    return [mx + (index % sx), my + Math.floor(row / sz), mz + (row % sz)]
  }

  surface(top: number, blocks: Block[]) {
    const [sx, sy, sz] = this.size
    const [mx, my, mz] = this.min
    const height = Math.min(sy, top - my + 1)
    const layer = sx * sz
    const cells = this.cells
    let i = 0
    for (let y = 0; y < height; y++) {
      for (let z = 0; z < sz; z++) {
        for (let x = 0; x < sx; x++, i++) {
          const t = cells[i]
          if (!t) continue
          if (
            x > 0 &&
            x + 1 < sx &&
            z > 0 &&
            z + 1 < sz &&
            y > 0 &&
            y + 1 < height &&
            cells[i - 1]?.box === cube &&
            cells[i + 1]?.box === cube &&
            cells[i - sx]?.box === cube &&
            cells[i + sx]?.box === cube &&
            cells[i - layer]?.box === cube &&
            cells[i + layer]?.box === cube
          ) {
            continue
          }
          blocks.push({ id: this.first + i, pos: [x + mx, y + my, z + mz], tile: t })
        }
      }
    }
  }
}

export class Scene {
  readonly bounds: Bounds
  /** Number of cells. Every block ID is below it. */
  size = 0
  private readonly regions: Region[] = []
  private readonly live?: Region
  private readonly palette = new Map<string, Tile>()
  private readonly surface: Block[] = []
  private top?: number
  private order = -1
  /** Live cells written since the last `takeChanges`, undefined when all may have changed. */
  private written?: Set<number>
  /** The box around all cells. The simulated range can be larger than the schematic. */
  readonly reach: Bounds

  constructor(blueprint: Blueprint, cold?: CheckpointRecord) {
    this.bounds = this.reach = blueprintBounds(blueprint)
    if (cold) {
      const min = local(cold.bounds.min, cold.placementOffset)
      const max = local(cold.bounds.max, cold.placementOffset)
      const { min: low, max: high } = this.bounds
      this.reach = {
        min: [Math.min(min[0], low[0]), Math.min(min[1], low[1]), Math.min(min[2], low[2])],
        max: [Math.max(max[0], high[0]), Math.max(max[1], high[1]), Math.max(max[2], high[2])],
      }
      this.live = this.add(min, [max[0] - min[0] + 1, max[1] - min[1] + 1, max[2] - min[2] + 1])
      for (const [pos, state] of cold.cells) {
        this.live.cells[this.live.index(local(pos, cold.placementOffset))] = this.material(state)
      }
    }
    for (const { min, size, palette, paletteIndex } of blueprint.regions) {
      const [sx, sy, sz] = size
      // Keep the decorative part of a schematic outside the configured simulation bounds.
      if (
        this.live &&
        this.live.index(min) >= 0 &&
        this.live.index([min[0] + sx - 1, min[1] + sy - 1, min[2] + sz - 1]) >= 0
      ) {
        continue
      }
      const region = this.add(min, size)
      const tiles = palette.map(({ name, properties }) => {
        if (/^minecraft:(?:cave_|void_)?air$/.test(name)) return undefined
        const props = Object.entries(properties)
          .map(([key, value]) => `${key}=${value}`)
          .join(",")
        return this.material(props ? `${name}[${props}]` : name)
      })
      let i = 0
      for (let y = 0; y < sy; y++) {
        for (let z = 0; z < sz; z++) {
          for (let x = 0; x < sx; x++, i++) {
            if (this.live && this.live.index([min[0] + x, min[1] + y, min[2] + z]) >= 0) continue
            region.cells[i] = tiles[paletteIndex(x, y, z)]
          }
        }
      }
    }
  }

  private add(min: Pos, size: Pos) {
    const region = new Region(this.size, min, size)
    this.size += region.cells.length
    this.regions.push(region)
    return region
  }

  private material(state: string) {
    let t = this.palette.get(state)
    if (!t) {
      t = createTile(state)
      this.palette.set(state, t)
    }
    return t
  }

  at(pos: Pos) {
    for (const region of this.regions) {
      const index = region.index(pos)
      if (index >= 0) return region.cells[index]
    }
  }

  nameAt(pos: Pos) {
    return this.at(pos)?.name ?? "minecraft:air"
  }

  /** A block as people read it, such as "Oak door · 1, 2, 3". */
  label(pos: Pos) {
    return `${blockName(this.nameAt(pos))} · ${pos.join(", ")}`
  }

  /** Every block above the layer `after`, up to the layer `top`. */
  *cells(after: number, top: number): Generator<Cell> {
    for (const region of this.regions) {
      const { cells, first, min, size } = region
      const layer = size[0] * size[2]
      const end = Math.min(cells.length, (top - min[1] + 1) * layer)
      for (let i = Math.max(0, (after - min[1] + 1) * layer); i < end; i++) {
        const tile = cells[i]
        if (tile) yield { region: first, pos: region.position(i), state: tile.state }
      }
    }
  }

  /** Whether any block may have changed since the last `takeChanges`. */
  get changed() {
    return this.written?.size !== 0
  }

  /**
   * The cells written since the last call, or undefined when all blocks have to be read again. Only
   * one copy of the scene can follow it this way.
   */
  takeChanges(): Cell[] | undefined {
    const { live, written } = this
    this.written = new Set()
    if (!live || !written) return written && []
    return Array.from(written, (i) => ({
      region: live.first,
      pos: live.position(i),
      state: live.cells[i]?.state,
    }))
  }

  apply(changes: Change[], offset: Pos, reset = false) {
    if (!this.live || (!reset && !changes.length)) return
    if (reset) {
      this.live.cells.fill(undefined)
      this.written = undefined
    }
    for (const { pos, state } of changes) {
      const i = this.live.index(local(pos, offset))
      this.live.cells[i] = state === null ? undefined : this.material(state)
      this.written?.add(i)
    }
    this.top = undefined
  }

  ordered(top: number, [dx, dy, dz]: Pos) {
    if (this.top !== top) {
      this.surface.length = 0
      for (const region of this.regions) region.surface(top, this.surface)
      this.top = top
      this.order = -1
    }
    // Across a ray, every non-equal cell index increases towards the camera in
    // its axis direction. The painter order only changes at octant boundaries.
    const order = (dx > 0 ? 1 : 0) + (dy > 0 ? 2 : 0) + (dz > 0 ? 4 : 0)
    if (order !== this.order) {
      this.surface.sort(
        ({ pos: a }, { pos: b }) => (a[1] - b[1]) * dy || (a[2] - b[2]) * dz || (a[0] - b[0]) * dx,
      )
      this.order = order
    }
    return this.surface
  }
}

type Point = [number, number]
type Face = [a: Point, b: Point]

function contains([a, b]: Face, x: number, y: number) {
  const det = a[0] * b[1] - a[1] * b[0]
  if (Math.abs(det) < 1e-8) return false
  const u = (x * b[1] - y * b[0]) / det
  const v = (y * a[0] - x * a[1]) / det
  return u >= 0 && u <= 1 && v >= 0 && v <= 1
}

/** What the textures need to be drawn exactly below the 2D picture. */
export interface Camera {
  /** Column-major. Depth runs from 0 on the viewer's side to 1. */
  viewProjection: Float32Array
  /** A distant point towards the viewer. */
  eye: Float32Array
}

function dot(v: Pos, x: number, y: number, z: number) {
  return v[0] * x + v[1] * y + v[2] * z
}

const home = { yaw: Math.PI / 4, pitch: 0.57 }

// Draw and hit-test the same three faces, all starting at the corner nearest the camera.
export function projection(
  scene: Scene,
  width: number,
  height: number,
  yaw: number,
  pitch: number,
  zoom: number,
  pan: Point,
  top: number,
) {
  const { min, max } = scene.bounds
  const s = Math.sin(yaw),
    c = Math.cos(yaw),
    p = Math.sin(pitch),
    q = Math.cos(pitch)
  const signs: Pos = [s >= 0 ? 1 : -1, p >= 0 ? 1 : -1, c >= 0 ? 1 : -1]
  const sx = max[0] - min[0] + 1,
    sy = max[1] - min[1] + 1,
    sz = max[2] - min[2] + 1
  // Fit the home view only. Fitting the current angle would zoom while the user rotates.
  const across = sx * Math.cos(home.yaw) + sz * Math.sin(home.yaw)
  const tall = sy * Math.cos(home.pitch) + across * Math.sin(home.pitch)
  const scale = zoom * Math.min(width / across, height / tall) * 0.84
  const right: Pos = [c * scale, 0, -s * scale]
  const down: Pos = [s * p * scale, -q * scale, c * p * scale]
  const center: Pos = [min[0] + sx / 2, min[1] + sy / 2, min[2] + sz / 2]
  const originX = width / 2 + pan[0] - dot(right, ...center)
  const originY = height / 2 + pan[1] - dot(down, ...center)
  const shapes = new Map<Box, { x: number; y: number; faces: Face[] }>()
  function project(box: Box) {
    let projected = shapes.get(box)
    if (!projected) {
      const x = box[0] + (signs[0] > 0 ? box[3] : 0)
      const y = box[1] + (signs[1] > 0 ? box[4] : 0)
      const z = box[2] + (signs[2] > 0 ? box[5] : 0)
      const edge = (axis: number): Point => {
        const d = -signs[axis] * box[axis + 3]
        return [d * right[axis], d * down[axis]]
      }
      const a = edge(0),
        b = edge(1),
        d = edge(2)
      projected = {
        x: dot(right, x, y, z),
        y: dot(down, x, y, z),
        faces: [
          [b, d],
          [a, d],
          [a, b],
        ],
      }
      shapes.set(box, projected)
    }
    return projected
  }
  /** The middle of a block's upper edge, or undefined when it is cut away or out of view. */
  function anchor(pos: Pos): Point | undefined {
    if (pos[1] > top) return
    const [x, y, z, w, h, d] = scene.at(pos)?.box ?? cube
    const middle: Pos = [pos[0] + x + w / 2, pos[1] + y + h / 2, pos[2] + z + d / 2]
    const px = originX + dot(right, ...middle)
    const py = originY + dot(down, ...middle)
    if (px < 0 || px > width || py < 0 || py > height) return
    return [px, py - (Math.abs(down[0]) * w + Math.abs(down[1]) * h + Math.abs(down[2]) * d) / 2]
  }
  /**
   * The edges of a box that lie in front of its blocks, or the three behind them. Solid lines only:
   * a box may span the whole world, and dashes would be cut along its full length.
   */
  function outline(ctx: CanvasRenderingContext2D, area: Bounds, front: boolean) {
    // Each bit of a corner tells whether it is on the camera's side of that axis.
    const corner = (bits: number): Point => {
      const side = (axis: number) =>
        ((bits >> axis) & 1) === (signs[axis] > 0 ? 1 : 0) ? area.max[axis] + 1 : area.min[axis]
      const at: Pos = [side(0), side(1), side(2)]
      return [originX + dot(right, ...at), originY + dot(down, ...at)]
    }
    ctx.beginPath()
    for (let bits = 1; bits < 8; bits++) {
      for (const bit of [1, 2, 4]) {
        if (!(bits & bit) || (bits === bit) === front) continue
        ctx.moveTo(...corner(bits))
        ctx.lineTo(...corner(bits - bit))
      }
    }
    // The dark casing keeps the line visible over light themes and blocks.
    ctx.lineWidth = 4
    ctx.strokeStyle = "#152039"
    ctx.stroke()
    ctx.lineWidth = 2
    ctx.strokeStyle = "#e879f9"
    ctx.stroke()
  }
  function camera(): Camera {
    const toward: Pos = [s * q, p, c * q]
    const { min: low, max: high } = scene.reach
    const middle: Pos = [
      (low[0] + high[0] + 1) / 2,
      (low[1] + high[1] + 1) / 2,
      (low[2] + high[2] + 1) / 2,
    ]
    // Some models stick out of their cell, so leave room for one more block on every side.
    const depth =
      Math.abs(toward[0]) * (high[0] - low[0] + 3) +
      Math.abs(toward[1]) * (high[1] - low[1] + 3) +
      Math.abs(toward[2]) * (high[2] - low[2] + 3)
    const column = (axis: number) => [
      (2 * right[axis]) / width,
      (-2 * down[axis]) / height,
      -toward[axis] / depth,
      0,
    ]
    return {
      viewProjection: new Float32Array([
        ...column(0),
        ...column(1),
        ...column(2),
        (2 * originX) / width - 1,
        1 - (2 * originY) / height,
        0.5 + dot(toward, ...middle) / depth,
        1,
      ]),
      eye: new Float32Array(middle.map((n, axis) => n + toward[axis] * depth * 1000)),
    }
  }
  /** The selected block alone, unless it is cut away or gone. */
  function only(pos?: Pos): Block[] {
    const tile = pos && pos[1] <= top ? scene.at(pos) : undefined
    return pos && tile ? [{ id: -1, pos, tile }] : []
  }
  /**
   * With the answers of a pick, only accepted blocks keep their full color. When the blocks are
   * `textured`, on the canvas below, this one only marks the accepted and the selected ones.
   */
  function draw(
    ctx: CanvasRenderingContext2D,
    selected?: Pos,
    answers?: Uint8Array,
    framed?: Bounds,
    textured = false,
  ) {
    ctx.clearRect(0, 0, width, height)
    ctx.lineJoin = "round"
    if (framed) {
      // Textured blocks cannot cover the far edges, so these have to look distant.
      if (textured) ctx.globalAlpha = 0.3
      outline(ctx, framed, false)
      ctx.globalAlpha = 1
    }
    const shown = textured && !answers ? only(selected) : scene.ordered(top, signs)
    for (const { id, pos, tile } of shown) {
      const box = project(tile.box)
      const x = originX + dot(right, ...pos) + box.x
      const y = originY + dot(down, ...pos) + box.y
      if (x < -2 * scale || x > width + 2 * scale || y < -2 * scale || y > height + 2 * scale) {
        continue
      }
      const active =
        selected && pos[0] === selected[0] && pos[1] === selected[1] && pos[2] === selected[2]
      const accepted = answers?.[id] === ACCEPTED
      if (textured && !accepted && !active) continue
      ctx.globalAlpha = !answers || accepted || active ? 1 : 0.2
      ctx.lineWidth = active ? 2.5 : accepted ? 1.5 : 0.7
      ctx.strokeStyle = active ? "#fff692" : accepted ? "#3794ff" : "#15203999"
      for (let i = 0; i < 3; i++) {
        const [a, b] = box.faces[i]
        ctx.beginPath()
        ctx.moveTo(x, y)
        ctx.lineTo(x + a[0], y + a[1])
        ctx.lineTo(x + a[0] + b[0], y + a[1] + b[1])
        ctx.lineTo(x + b[0], y + b[1])
        ctx.closePath()
        if (!textured) {
          ctx.fillStyle = tile.shades[i]
          ctx.fill()
        } else if (accepted) tint(ctx)
        ctx.stroke()
      }
    }
    ctx.globalAlpha = 1
    if (framed) outline(ctx, framed, true)
    ctx.font = "bold 12px monospace"
    for (let i = 0; i < 3; i++) {
      const dx = right[i] / scale,
        dy = down[i] / scale
      ctx.fillStyle = ctx.strokeStyle = ["#f87171", "#4ade80", "#60a5fa"][i]
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(42, height - 42)
      ctx.lineTo(42 + dx * 24, height - 42 + dy * 24)
      ctx.stroke()
      ctx.fillText("XYZ"[i], 38 + dx * 32, height - 38 + dy * 32)
    }
  }
  function pick(px: number, py: number) {
    const blocks = scene.ordered(top, signs)
    for (let i = blocks.length - 1; i >= 0; i--) {
      const { pos, tile } = blocks[i]
      const box = project(tile.box)
      const x = px - originX - dot(right, ...pos) - box.x
      const y = py - originY - dot(down, ...pos) - box.y
      if (Math.abs(x) > 2 * scale || Math.abs(y) > 2 * scale) continue
      for (const face of box.faces) if (contains(face, x, y)) return pos
    }
  }
  function cycle(selected: Pos | undefined, step: number) {
    const blocks = scene.ordered(top, signs)
    if (!blocks.length) return
    const i = selected
      ? blocks.findIndex(({ pos }) => pos.every((n, axis) => n === selected[axis]))
      : -1
    const next =
      i < 0 ? (step > 0 ? 0 : blocks.length - 1) : (i + step + blocks.length) % blocks.length
    return blocks[next].pos
  }
  return {
    /** Farthest first. Sorted on demand, because textured blocks are drawn without it. */
    get blocks() {
      return scene.ordered(top, signs)
    },
    anchor,
    camera,
    draw,
    pick,
    cycle,
  }
}

/** Fill the current path with a light blue in place of what this canvas shows there. */
function tint(ctx: CanvasRenderingContext2D) {
  ctx.globalCompositeOperation = "destination-out"
  ctx.fillStyle = "#000"
  ctx.fill()
  ctx.globalCompositeOperation = "source-over"
  ctx.fillStyle = "#3794ff66"
  ctx.fill()
}

interface Label {
  /** The point the label belongs to. */
  x: number
  y: number
  width: number
  height: number
  left: number
  top: number
}

/**
 * Place labels above their points without overlaps, the lowest point first. A label moves up past
 * the ones in its way, or down from its point when it would rise above `ceiling`.
 */
export function stackLabels(labels: Label[], width: number, ceiling: number) {
  const placed: Label[] = []
  function settle(label: Label, from: number, up: boolean) {
    // Whole pixels keep the comparisons exact, so every move clears the label it hit.
    label.top = Math.round(from)
    for (;;) {
      const hit = placed.find(
        (other) =>
          label.left < other.left + other.width + 2 &&
          other.left < label.left + label.width + 2 &&
          label.top < other.top + other.height + 2 &&
          other.top < label.top + label.height + 2,
      )
      if (!hit) return
      label.top = up ? hit.top - label.height - 2 : hit.top + hit.height + 2
    }
  }
  for (const label of labels.toSorted((a, b) => b.y - a.y)) {
    label.left = Math.max(0, Math.min(width - label.width, Math.round(label.x - label.width / 2)))
    settle(label, label.y - label.height - 6, true)
    if (label.top < ceiling) settle(label, Math.max(label.y, ceiling) + 6, false)
    placed.push(label)
  }
}

const ACCEPTED = 1
const REJECTED = 2

interface RunningPick {
  request: PickRequest
  /** ACCEPTED or REJECTED by block ID, 0 while the request was not asked about the block. */
  answers: Uint8Array
  /** Whether any block was rejected. Until then the picture looks as usual. */
  selective: boolean
  /** The focused element when the pick started. */
  opener: Element | null
  /** The block reached with the keys, or the last one refused. */
  reached?: Pos
}

/** Ask about the blocks not asked about yet, nearest first. False when the time ran out. */
function survey(current: RunningPick, blocks: Block[]) {
  const { request, answers } = current
  const deadline = performance.now() + 20
  for (let i = blocks.length - 1; i >= 0; i--) {
    const { id, pos } = blocks[i]
    if (answers[id]) continue
    if (performance.now() > deadline) return false
    const accepted = request.reject(pos) === undefined
    answers[id] = accepted ? ACCEPTED : REJECTED
    if (!accepted) current.selective = true
  }
  return true
}

/** `onPicking` runs when a pick starts and when it ends. The scene must not change in between. */
export function mountScene(
  root: HTMLElement,
  scene: Scene,
  select: (pos: Pos) => void,
  onPicking: (active: boolean) => void,
) {
  const canvas = el("canvas", "mt-canvas")
  canvas.tabIndex = 0
  canvas.setAttribute(
    "aria-label",
    l10n.t(
      "Schematic. Arrow keys rotate, Shift and arrows pan, plus and minus zoom. Use [ and ] to select blocks.",
    ),
  )
  const ctx = canvas.getContext("2d")
  if (!ctx) throw new Error(l10n.t("A 2D canvas is required to view this schematic."))
  const layer = el("input", "")
  layer.type = "range"
  layer.min = String(scene.bounds.min[1])
  layer.max = String(scene.bounds.max[1])
  layer.value = layer.max
  const label = el("span", "", l10n.t("All layers"))
  const cut = el("label", "mt-cut", label, layer)
  let { yaw, pitch } = home
  let zoom = 1
  const pan: Point = [0, 0]
  const labels = el("div", "mt-marks")
  const marked: { pos: Pos; node: HTMLButtonElement }[] = []
  const prompt = el("strong", "")
  const reply = el("span", "")
  reply.setAttribute("role", "status")
  const banner = el("div", "mt-pick", prompt, reply, button(l10n.t("Cancel picking"), cancel))
  banner.hidden = true
  const stage = el("div", "mt-picture", canvas, labels, banner)
  let selected: Pos | undefined
  let picking: RunningPick | undefined
  let framed: Bounds | undefined
  let turned: (() => void) | undefined
  let frame: number | undefined
  let backdrop: HTMLCanvasElement | undefined
  let textured: TexturedPicture | undefined
  /** The highest layer to draw. */
  let cutoff = Infinity
  function view() {
    const { clientWidth, clientHeight } = canvas
    return projection(scene, clientWidth, clientHeight, yaw, pitch, zoom, pan, cutoff)
  }
  const paint = () => {
    if (frame !== undefined) return
    frame = requestAnimationFrame(() => {
      frame = undefined
      const { clientWidth, clientHeight } = canvas
      const ratio = Math.min(devicePixelRatio, 2)
      const w = Math.round(clientWidth * ratio)
      const h = Math.round(clientHeight * ratio)
      if (!w || !h) return
      if (canvas.width !== w) canvas.width = w
      if (canvas.height !== h) canvas.height = h
      // Not `ratio`: rounding the size would then shift this picture against the textures.
      ctx.setTransform(w / clientWidth, 0, 0, h / clientHeight, 0, 0)
      const current = view()
      const surveyed = !picking || survey(picking, current.blocks)
      const answers = picking?.selective ? picking.answers : undefined
      const covered = textured?.draw(current.camera(), cutoff) ?? false
      stage.classList.toggle("mt-textured", covered)
      stage.classList.toggle("mt-dimmed", covered && answers !== undefined)
      current.draw(ctx, picking ? picking.reached : selected, answers, framed, covered)
      arrange(ctx, current.anchor)
      if (!surveyed) paint()
    })
  }
  /** Draw the blocks with textures, or in flat colors without any. */
  function texture(textures?: Textures) {
    textured?.dispose()
    backdrop?.remove()
    textured = backdrop = undefined
    if (textures) {
      backdrop = el("canvas", "mt-texture")
      backdrop.setAttribute("aria-hidden", "true")
      canvas.before(backdrop)
      textured = textures.show(backdrop, scene, paint)
    }
    paint()
  }
  function arrange(brush: CanvasRenderingContext2D, anchor: (pos: Pos) => Point | undefined) {
    const visible: { node: HTMLButtonElement; at: Point }[] = []
    for (const { pos, node } of marked) {
      const at = anchor(pos)
      // Hiding the focused label would drop the focus, and with it the keys that move the view.
      if (!at && node === document.activeElement) canvas.focus({ preventScroll: true })
      node.hidden = !at
      if (at) visible.push({ node, at })
    }
    const placed = visible.map(({ node, at: [x, y] }) => ({
      node,
      x,
      y,
      width: node.offsetWidth,
      height: node.offsetHeight,
      left: 0,
      top: 0,
    }))
    stackLabels(placed, canvas.clientWidth, banner.offsetHeight)
    brush.strokeStyle = "#3794ff"
    brush.lineWidth = 1.5
    for (const { node, x, y, width, height, left, top } of placed) {
      node.style.transform = `translate(${left}px, ${top}px)`
      brush.beginPath()
      brush.moveTo(x, y)
      brush.lineTo(left + width / 2, top + height / 2)
      brush.stroke()
    }
  }
  function addLabel(pos: Pos) {
    const entry: (typeof marked)[number] = {
      pos,
      node: button("", () => hit(entry.pos), "mt-mark"),
    }
    marked.push(entry)
    labels.append(entry.node)
    return entry
  }
  function mark(marks: Mark[]) {
    // Keep the buttons, so that a new list does not take the focus from a label.
    marks.forEach(({ pos, label: name, active }, i) => {
      const entry = marked.at(i) ?? addLabel(pos)
      entry.pos = pos
      entry.node.textContent = name
      entry.node.setAttribute("aria-current", String(active))
    })
    for (const { node } of marked.splice(marks.length)) node.remove()
    paint()
  }
  function hit(pos: Pos) {
    if (picking) answer(picking, pos)
    else select(pos)
  }
  function answer(current: RunningPick, pos: Pos) {
    const reason = current.request.reject(pos)
    if (reason === undefined) {
      finish(current, () => current.request.done(pos))
      return
    }
    current.reached = pos
    reply.textContent = reason
    paint()
  }
  function cancel() {
    if (picking) finish(picking, picking.request.cancel)
  }
  function cancelOnEscape(event: KeyboardEvent) {
    if (event.key !== "Escape" || event.isComposing) return
    event.preventDefault()
    event.stopPropagation()
    cancel()
  }
  /** End a pick the user answered or cancelled. The focus returns unless the request moves it. */
  function finish({ opener }: RunningPick, report: () => void) {
    if (stage.contains(document.activeElement)) canvas.focus({ preventScroll: true })
    end()
    report()
    if (document.activeElement === canvas && opener instanceof HTMLElement) opener.focus()
  }
  function end() {
    picking = undefined
    document.removeEventListener("keydown", cancelOnEscape, true)
    stage.classList.remove("mt-picking")
    canvas.removeAttribute("aria-description")
    banner.hidden = true
    onPicking(false)
    paint()
  }
  function pick(request: PickRequest) {
    if (picking) throw new Error("A pick is already running.")
    const current: RunningPick = {
      request,
      answers: new Uint8Array(scene.size),
      selective: false,
      opener: document.activeElement,
    }
    picking = current
    onPicking(true)
    document.addEventListener("keydown", cancelOnEscape, true)
    stage.classList.add("mt-picking")
    canvas.setAttribute("aria-description", request.prompt)
    prompt.textContent = request.prompt
    reply.textContent = ""
    banner.hidden = false
    canvas.focus()
    paint()
    return () => {
      if (picking === current) end()
    }
  }
  function turn(next: number) {
    if (next === yaw) return
    yaw = next
    turned?.()
  }
  /** One watcher at a time: a new one replaces the last. */
  function watchTurn(report: (degrees: number) => void) {
    const start = yaw
    // Dragging right lowers the yaw here, but raises it in a camera cue.
    const watcher = () => report(((start - yaw) * 180) / Math.PI)
    turned = watcher
    return () => {
      if (turned === watcher) turned = undefined
    }
  }
  function fit() {
    pitch = home.pitch
    zoom = 1
    pan[0] = pan[1] = 0
    turn(home.yaw)
    paint()
  }
  function magnify(factor: number, x = 0, y = 0) {
    const next = Math.max(0.1, Math.min(512, zoom * factor))
    pan[0] = x + (pan[0] - x) * (next / zoom)
    pan[1] = y + (pan[1] - y) * (next / zoom)
    zoom = next
    paint()
  }
  function move(dx: number, dy: number, translate: boolean) {
    if (translate) {
      pan[0] += dx
      pan[1] += dy
    } else {
      pitch = Math.max(-1.55, Math.min(1.55, pitch + dy / 120))
      turn(yaw - dx / 120)
    }
    paint()
  }
  let drag: { id: number; x: number; y: number; pan: boolean; moved: boolean } | undefined
  canvas.addEventListener("pointerdown", (event) => {
    if (drag) return
    canvas.setPointerCapture(event.pointerId)
    drag = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      pan: event.shiftKey || event.button !== 0,
      moved: false,
    }
  })
  canvas.addEventListener("pointermove", (event) => {
    if (!drag || drag.id !== event.pointerId) return
    const dx = event.clientX - drag.x
    const dy = event.clientY - drag.y
    if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 4) return
    drag.moved = true
    drag.x = event.clientX
    drag.y = event.clientY
    move(dx, dy, drag.pan)
  })
  canvas.addEventListener("pointerup", (event) => {
    if (!drag || drag.id !== event.pointerId) return
    const click = !drag.moved && event.button === 0
    drag = undefined
    if (!click) return
    const rect = canvas.getBoundingClientRect()
    const pos = view().pick(event.clientX - rect.left, event.clientY - rect.top)
    if (pos) hit(pos)
  })
  canvas.addEventListener("lostpointercapture", (event) => {
    if (drag?.id === event.pointerId) drag = undefined
  })
  canvas.addEventListener("contextmenu", (event) => event.preventDefault())
  stage.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault()
      const delta =
        event.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? event.deltaY : event.deltaY * 16
      const rect = canvas.getBoundingClientRect()
      magnify(
        Math.exp(-delta / 450),
        event.clientX - rect.left - rect.width / 2,
        event.clientY - rect.top - rect.height / 2,
      )
    },
    { passive: false },
  )
  stage.addEventListener("keydown", (event) => {
    if (event.metaKey || event.altKey || event.ctrlKey) return
    switch (event.key) {
      case "ArrowUp":
        move(0, -20, event.shiftKey)
        break
      case "ArrowDown":
        move(0, 20, event.shiftKey)
        break
      case "ArrowLeft":
        move(-20, 0, event.shiftKey)
        break
      case "ArrowRight":
        move(20, 0, event.shiftKey)
        break
      case "+":
      case "=":
        magnify(1.25)
        break
      case "-":
        magnify(0.8)
        break
      case "0":
        fit()
        break
      case "[":
      case "]": {
        const pos = view().cycle(picking?.reached ?? selected, event.key === "]" ? 1 : -1)
        if (!pos) break
        if (picking) {
          picking.reached = pos
          reply.textContent = l10n.t("{0} · Press Enter to choose", scene.label(pos))
          paint()
        } else select(pos)
        break
      }
      case "Enter":
        // On a label or the Cancel button, Enter presses that button.
        if (!picking?.reached || event.target !== canvas) return
        answer(picking, picking.reached)
        break
      default:
        return
    }
    event.preventDefault()
  })
  layer.addEventListener("input", () => {
    cutoff = layer.value === layer.max ? Infinity : layer.valueAsNumber
    label.textContent = cutoff === Infinity ? l10n.t("All layers") : `Y ≤ ${cutoff}`
    paint()
  })
  const bar = tools(
    button(l10n.t("Fit"), fit),
    button("−", () => magnify(0.8)),
    button("+", () => magnify(1.25)),
  )
  if (layer.min !== layer.max) bar.append(cut)
  root.append(stage, bar, hint(l10n.t("Drag to rotate · Shift-drag to pan · Scroll to zoom")))
  const resize = new ResizeObserver(paint)
  resize.observe(canvas)
  paint()
  return {
    update(pos: Pos | undefined) {
      selected = pos
      paint()
    },
    frame(box?: Bounds) {
      framed = box
      paint()
    },
    mark,
    pick,
    watchTurn,
    texture,
    dispose() {
      if (picking) end()
      textured?.dispose()
      resize.disconnect()
      if (frame !== undefined) cancelAnimationFrame(frame)
    },
  }
}
