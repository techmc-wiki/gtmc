import fs from "node:fs"
import path from "node:path"

import type { Pos } from "@gtmc/microtiming/wire"
import type { MeshData } from "@gtmc/schematic/mesh-data"
import { expect, it } from "vite-plus/test"

import { litematic } from "../../../../packages/microtiming/test/litematic"
import { type Camera, projection } from "./scene"
import { openSimulation } from "./simulation"
import { BlockPack, SceneMesher } from "./textures"

const file = fs.readFileSync(path.join(__dirname, "../../../web/public/pack.zip"))
const pack = new BlockPack([file])

/** The cells with triangles in them. */
function meshed({ indices, normals, positions }: MeshData) {
  const cells = new Set<string>()
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = indices.subarray(i, i + 3)
    const cell = [0, 1, 2].map((axis) => {
      const sum = positions[a * 3 + axis] + positions[b * 3 + axis] + positions[c * 3 + axis]
      // A block is centered on its coordinates. Faces between two blocks belong to the one behind.
      return Math.round(sum / 3 - normals[a * 3 + axis] * 0.1)
    })
    cells.add(cell.join(","))
  }
  return [...cells].toSorted()
}

/** The vertices in an order that does not depend on earlier meshes. Atlas coordinates may differ. */
function surface({ positions, normals, colors }: MeshData) {
  return Array.from({ length: positions.length / 3 }, (_, i) =>
    [
      ...positions.subarray(i * 3, i * 3 + 3),
      ...normals.subarray(i * 3, i * 3 + 3),
      ...colors.subarray(i * 4, i * 4 + 4),
    ].join(" "),
  ).toSorted()
}

function mesh(mesher: SceneMesher, top = Infinity) {
  const result = mesher.mesh(top)
  if (!result) throw new Error("Expected blocks")
  return result
}

function place({ viewProjection: m }: Camera, width: number, height: number, [x, y, z]: Pos) {
  const clip = [0, 1, 2].map((row) => m[row] * x + m[row + 4] * y + m[row + 8] * z + m[row + 12])
  return { x: ((clip[0] + 1) / 2) * width, y: ((1 - clip[1]) / 2) * height, depth: clip[2] }
}

const corners = ({ min, max }: { min: Pos; max: Pos }) =>
  [0, 1, 2, 3, 4, 5, 6, 7].map((bits): Pos => [
    bits & 1 ? max[0] + 1 : min[0],
    bits & 2 ? max[1] + 1 : min[1],
    bits & 4 ? max[2] + 1 : min[2],
  ])

it("gives textures the same positions as the 2D picture, and depths that follow the viewer", () => {
  // Pistons can push blocks anywhere in the simulated range, not only inside the schematic.
  const simulated: { min: Pos; max: Pos } = { min: [-45, 58, 0], max: [-20, 70, 20] }
  const { scene } = openSimulation(
    litematic([
      {
        position: [-30, 60, 12],
        size: [6, 5, 4],
        palette: ["minecraft:stone", "minecraft:air"],
        block: (x, y, z) => ((x * 7 + y * 5 + z * 3) % 4 ? 1 : 0),
      },
    ]),
    JSON.stringify({ mode: "live", bounds: simulated }),
  )
  const blocks = Array.from(scene.cells(-Infinity, Infinity), ({ pos }) => pos)
  const [width, height] = [640, 360]
  let hidden = 0
  for (const yaw of [0.3, 2, -2.5, 5.5]) {
    for (const pitch of [-1.5, -0.4, 0.57, 1.5]) {
      for (const [zoom, pan] of [
        [1, [0, 0]],
        [3.5, [40, -25]],
      ] as const) {
        const view = projection(scene, width, height, yaw, pitch, zoom, [...pan], Infinity)
        const camera = view.camera()
        const at = (pos: Pos) => place(camera, width, height, pos)
        const label = `yaw ${yaw}, pitch ${pitch}, zoom ${zoom}`
        for (const corner of corners(simulated)) {
          expect(at(corner).depth, label).toBeGreaterThanOrEqual(0)
          expect(at(corner).depth, label).toBeLessThanOrEqual(1)
        }
        const [x, y, z] = camera.eye
        expect(at([x, y, z]).depth, label).toBeLessThan(0)
        for (const pos of blocks) {
          const center = at([pos[0] + 0.5, pos[1] + 0.5, pos[2] + 0.5])
          const anchor = view.anchor(pos)
          if (anchor) {
            const upper = Math.min(...corners({ min: pos, max: pos }).map((corner) => at(corner).y))
            expect(anchor[0], label).toBeCloseTo(center.x, 1)
            expect(anchor[1], label).toBeCloseTo(upper, 1)
          }
          // Whatever the 2D picture shows at the center of a block covers it, or is that block.
          const front = view.pick(center.x, center.y)
          if (!front) throw new Error(`Nothing at the center of ${pos.join(", ")}: ${label}`)
          if (front.every((n, axis) => n === pos[axis])) continue
          hidden++
          const nearer = at([front[0] + 0.5, front[1] + 0.5, front[2] + 0.5])
          expect(nearer.depth, label).toBeLessThan(center.depth)
        }
      }
    }
  }
  expect(hidden).toBeGreaterThan(0)
})

function openPiston() {
  const { scene, live } = openSimulation(
    litematic([
      {
        position: [0, 0, 0],
        size: [3, 2, 1],
        palette: [
          "minecraft:stone",
          "minecraft:air",
          "minecraft:lever[face=floor,facing=north,powered=false]",
          "minecraft:piston[extended=false,facing=east]",
        ],
        block: (x, y) => (y === 0 || x === 2 ? 0 : x + 2),
      },
    ]),
    JSON.stringify({
      mode: "live",
      bounds: { min: [0, 0, 0], max: [5, 2, 0] },
      placementOffset: [4, 64, -11],
    }),
  )
  if (!live) throw new Error("Expected piston simulation")
  return { scene, live }
}

it("follows a running simulation, and shows blocks while a piston moves them", () => {
  const { scene, live } = openPiston()
  const mesher = new SceneMesher(pack, scene)
  const before = surface(mesh(mesher))
  expect(mesher.outdated(Infinity)).toBe(false)

  live.step(live.actionAt([0, 1, 0]))
  expect(mesher.outdated(Infinity)).toBe(true)
  let moving = 0
  for (let gt = 2; gt <= 6; gt++) {
    const cells = meshed(mesh(mesher))
    for (const { pos } of scene.cells(-Infinity, Infinity)) {
      if (scene.nameAt(pos) !== "minecraft:moving_piston") continue
      moving++
      expect(cells).toContain(pos.join(","))
    }
    live.step()
  }
  expect(moving).toBeGreaterThan(0)
  expect(scene.nameAt([3, 1, 0])).toBe("minecraft:stone")
  const pushed = surface(mesh(mesher))
  expect(pushed).not.toEqual(before)

  live.reset()
  expect(surface(mesh(mesher))).toEqual(before)
})

it("cuts layers, and keeps what changes above the cut for later", () => {
  const { scene, live } = openPiston()
  const mesher = new SceneMesher(pack, scene)
  mesh(mesher)
  const cut = mesh(mesher, 0)
  expect(meshed(cut)).toEqual(["0,0,0", "1,0,0", "2,0,0"])
  live.step(live.actionAt([0, 1, 0]))
  for (let gt = 2; gt <= 6; gt++) live.step()
  expect(surface(mesh(mesher, 0))).toEqual(surface(cut))
  expect(mesher.mesh(-1)).toBeNull()
  const all = surface(mesh(mesher))
  // Only one mesher can follow a scene, so the first one ends here.
  expect(all).toEqual(surface(mesh(new SceneMesher(pack, scene))))
  expect(all).not.toEqual(surface(cut))
})

it("shows blocks that the pack does not know, in regions far apart", () => {
  const { scene } = openSimulation(
    litematic([
      {
        position: [-3000, 5, -3000],
        size: [2, 1, 1],
        palette: ["example:machine[powered=true]", "minecraft:stone"],
        block: (x) => x,
      },
      {
        position: [3000, 60, 3000],
        size: [1, 1, 1],
        palette: ["example:machine[powered=false]"],
        block: () => 0,
      },
    ]),
  )
  const cells = meshed(mesh(new SceneMesher(pack, scene)))
  expect(cells).toEqual(["-2999,5,-3000", "-3000,5,-3000", "3000,60,3000"])
})

it("shows blocks that the game draws without a model", () => {
  const palette = [
    "minecraft:bubble_column[drag=false]",
    "minecraft:stone",
    "minecraft:conduit[waterlogged=false]",
    "minecraft:end_portal",
    "minecraft:end_gateway",
  ]
  const { scene } = openSimulation(
    litematic([{ position: [0, 0, 0], size: [5, 1, 1], palette, block: (x) => x }]),
  )
  const cells = meshed(mesh(new SceneMesher(pack, scene)))
  // Water has back faces, which count for the cells next to it.
  expect(cells).toEqual(expect.arrayContaining(["0,0,0", "1,0,0", "2,0,0", "3,0,0", "4,0,0"]))
})

it("has no mesh for a schematic of air", () => {
  const { scene } = openSimulation(
    litematic([
      { position: [0, 0, 0], size: [2, 2, 2], palette: ["minecraft:air"], block: () => 0 },
    ]),
  )
  expect(new SceneMesher(pack, scene).mesh(Infinity)).toBeNull()
})

it("draws with the other packs when one is damaged", () => {
  const damaged = new BlockPack([file, file.subarray(0, 1000)])
  const { scene } = openSimulation(
    litematic([
      { position: [0, 0, 0], size: [1, 1, 1], palette: ["minecraft:stone"], block: () => 0 },
    ]),
  )
  expect(damaged.incomplete).toBe(true)
  expect(surface(mesh(new SceneMesher(damaged, scene)))).toEqual(
    surface(mesh(new SceneMesher(pack, scene))),
  )
})
