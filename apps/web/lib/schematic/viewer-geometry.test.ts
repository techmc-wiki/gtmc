import {
  orbitRig,
  perspective,
  rigPose,
  viewMatrices,
  type CameraMatrices,
  type Pose,
} from "vgpu/scene"
import { describe, expect, it } from "vite-plus/test"

import { frameBox, gridSegments, layerSliceBox, type BlockBox } from "./viewer-geometry"

// A 3×2×2 schematic whose content starts off-origin, as Litematica regions can.
const box: BlockBox = { minX: -5, minY: 7, minZ: 3, maxX: -3, maxY: 8, maxZ: 4 }

function segments(positions: Float32Array) {
  const result: number[][] = []
  for (let i = 0; i < positions.length; i += 6) result.push([...positions.subarray(i, i + 6)])
  return result
}

describe("gridSegments", () => {
  it("draws unit cells on block boundaries at the bottom face of the lowest layer", () => {
    const lines = segments(gridSegments(box, 1))

    for (const [x0, y0, z0, x1, y1, z1] of lines) {
      expect([y0, y1]).toEqual([7, 7])
      for (const value of [x0, z0, x1, z1]) expect(Number.isInteger(value)).toBe(true)
    }

    const xLines = lines.filter(([x0, , , x1]) => x0 === x1).map(([x]) => x)
    const zLines = lines.filter(([, , z0, , , z1]) => z0 === z1).map(([, , z]) => z)
    // Blocks span [x, x+1], so the 3 blocks from -5 need lines -5..-2, plus one margin cell.
    expect(xLines).toEqual([-6, -5, -4, -3, -2, -1])
    expect(zLines).toEqual([2, 3, 4, 5, 6])
  })
})

describe("layerSliceBox", () => {
  it("keeps world coordinates and clamps the layer into the box", () => {
    expect(layerSliceBox(box, { mode: "single", y: 8 })).toEqual({ ...box, minY: 8, maxY: 8 })
    expect(layerSliceBox(box, { mode: "below", y: 99 })).toEqual(box)
    expect(layerSliceBox(box, { mode: "single", y: 0 })).toEqual({ ...box, minY: 7, maxY: 7 })
  })
})

/** Column-major world → clip transform, then perspective divide. */
function project(matrix: Float32Array, x: number, y: number, z: number) {
  const clipX = matrix[0] * x + matrix[4] * y + matrix[8] * z + matrix[12]
  const clipY = matrix[1] * x + matrix[5] * y + matrix[9] * z + matrix[13]
  const clipW = matrix[3] * x + matrix[7] * y + matrix[11] * z + matrix[15]
  return { x: clipX / clipW, y: clipY / clipW, w: clipW }
}

describe("frameBox", () => {
  it.each([0.5, 1, 2])("keeps every corner inside a viewport of aspect %s", (aspect) => {
    const { target, position } = frameBox(box, 50, aspect)
    const dx = position[0] - target[0]
    const dy = position[1] - target[1]
    const dz = position[2] - target[2]
    const distance = Math.hypot(dx, dy, dz)
    const rig = orbitRig({
      target,
      distance,
      yaw: Math.atan2(dx, dz),
      pitch: Math.asin(dy / distance),
    })
    const pose: Pose = { position: new Float32Array(3), quaternion: new Float32Array(4) }
    rigPose(rig, pose)
    const projection = perspective({ fov: 50, near: 0.05, far: 1000 }, aspect, new Float32Array(16))
    const matrices: CameraMatrices = {
      view: new Float32Array(16),
      viewProjection: new Float32Array(16),
    }
    viewMatrices(pose, projection, matrices)

    // Blocks span [x, x+1], so the far corners sit one past the max coordinates.
    for (const x of [box.minX, box.maxX + 1]) {
      for (const y of [box.minY, box.maxY + 1]) {
        for (const z of [box.minZ, box.maxZ + 1]) {
          const corner = project(matrices.viewProjection, x, y, z)
          expect(corner.w).toBeGreaterThan(0)
          expect(Math.abs(corner.x)).toBeLessThanOrEqual(1)
          expect(Math.abs(corner.y)).toBeLessThanOrEqual(1)
        }
      }
    }
  })
})
