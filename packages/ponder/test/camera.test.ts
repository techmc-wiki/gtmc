import { readFileSync } from "node:fs"

import {
  BlockPos,
  computeCamera,
  createPonderResources,
  createScene,
  type PonderResourcesJson,
  type SceneCamera,
  type SceneRay,
  type StructureTemplate,
} from "@gtmc/ponder"
import { describe, expect, test } from "vite-plus/test"

const resources = createPonderResources(
  JSON.parse(
    readFileSync(new URL("./fixtures/mini-resources.json", import.meta.url), "utf-8"),
  ) as PonderResourcesJson,
)

const WIDTH = 800
const HEIGHT = 600

const template: StructureTemplate = {
  size: new BlockPos(5, 1, 5),
  blocks: [],
  unknownBlocks: [],
  ignoredEntityCount: 0,
}

const scene = createScene({ schematic: "./empty.nbt", program: () => {} }, template, resources)
const camera: SceneCamera = computeCamera(scene, WIDTH, HEIGHT, 0)

describe("computeCamera", () => {
  test("the middle of the base plate maps to the viewport center", () => {
    const [x, y] = camera.sceneToScreen([2.5, 1, 2.5])

    expect(x).toBeCloseTo(WIDTH / 2, 6)
    expect(y).toBeCloseTo(HEIGHT / 2, 6)
  })

  test("moving one block up moves the projected point up the screen", () => {
    const base = camera.sceneToScreen([2.5, 1, 2.5])[1]
    const raised = camera.sceneToScreen([2.5, 2, 2.5])[1]

    expect(raised).toBeLessThan(base)
  })
})

/** Distance from `point` to the ray, in blocks. */
function offRay(ray: SceneRay, point: readonly [number, number, number]): number {
  const v = point.map((c, i) => c - ray.origin[i]!)
  const t = v[0]! * ray.direction[0] + v[1]! * ray.direction[1] + v[2]! * ray.direction[2]
  return Math.hypot(...v.map((c, i) => c - t * ray.direction[i]!))
}

describe("computeCamera, perspective", () => {
  const perspective = createScene(
    { schematic: "./empty.nbt", program: (builder) => builder.usePerspective() },
    { ...template, size: new BlockPos(6, 2, 4) },
    resources,
  )
  perspective.begin()
  const view = { yaw: 20, pitch: -10, zoom: 1.5, panX: 30, panY: -12 }
  const near = computeCamera(perspective, WIDTH, HEIGHT, 0, view)

  test("the centre of the bounds maps to the panned viewport centre", () => {
    const [x, y] = near.sceneToScreen([3, 1, 2])

    expect(x).toBeCloseTo(WIDTH / 2 + 30, 6)
    expect(y).toBeCloseTo(HEIGHT / 2 - 12, 6)
  })

  test("starts from the south-east, looking down", () => {
    const [dx, dy, dz] = computeCamera(perspective, WIDTH, HEIGHT, 0).viewDir

    expect(dx).toBeCloseTo(dz, 6)
    expect(dx).toBeGreaterThan(0)
    expect(dy).toBeGreaterThan(0)
  })

  const span = (z: number) => near.sceneToScreen([1, 0, z])[0] - near.sceneToScreen([0, 0, z])[0]

  test("nearer blocks look bigger", () => {
    expect(Math.abs(span(4))).toBeGreaterThan(Math.abs(span(0)))
  })

  test("the ray through a projected point passes through it, away from the viewer", () => {
    for (const point of [
      [0, 0, 0],
      [6, 2, 4],
      [5.5, 0.25, 0.75],
    ] as const) {
      const [x, y] = near.sceneToScreen(point)
      const ray = near.rayThrough(x, y)

      expect(offRay(ray, point)).toBeLessThan(1e-4)
      const v = point.map((c, i) => c - ray.origin[i]!)
      expect(
        v[0]! * ray.direction[0] + v[1]! * ray.direction[1] + v[2]! * ray.direction[2],
      ).toBeGreaterThan(0)
    }
  })

  test("clip space agrees with the screen projection and keeps depth in range", () => {
    const m = near.viewProj
    const p = [5.5, 0.25, 0.75] as const
    const clip = [0, 1, 2, 3].map(
      (r) => m[r]! * p[0] + m[4 + r]! * p[1] + m[8 + r]! * p[2] + m[12 + r]!,
    )
    const [x, y] = near.sceneToScreen(p)

    expect(((clip[0]! / clip[3]! + 1) / 2) * WIDTH).toBeCloseTo(x, 2)
    expect(((1 - clip[1]! / clip[3]!) / 2) * HEIGHT).toBeCloseTo(y, 2)
    expect(clip[2]! / clip[3]!).toBeGreaterThan(0)
    expect(clip[2]! / clip[3]!).toBeLessThan(1)
  })

  test("a free camera at the orbit eye draws the same picture", () => {
    const orbit = { ...view, panX: 0, panY: 0 }
    const eye = computeCamera(perspective, WIDTH, HEIGHT, 0, orbit).rayThrough(
      WIDTH / 2,
      HEIGHT / 2,
    ).origin
    const free = computeCamera(perspective, WIDTH, HEIGHT, 0, { ...orbit, eye })
    const reference = computeCamera(perspective, WIDTH, HEIGHT, 0, orbit)

    for (const point of [
      [0, 0, 0],
      [6, 2, 4],
      [5.5, 0.25, 0.75],
    ] as const) {
      const [x, y] = free.sceneToScreen(point)
      const [ex, ey] = reference.sceneToScreen(point)
      expect(x).toBeCloseTo(ex, 3)
      expect(y).toBeCloseTo(ey, 3)
    }
    expect(free.pixelsPerBlock).toBeCloseTo(reference.pixelsPerBlock, 6)
  })

  test("a free camera inside the bounds sees what lies ahead and keeps it in depth range", () => {
    const free = computeCamera(perspective, WIDTH, HEIGHT, 0, { ...view, eye: [3, 1, 2] })
    const ahead = free.rayThrough(WIDTH / 2 + view.panX, HEIGHT / 2 + view.panY)
    const point = ahead.direction.map((d, i) => ahead.origin[i]! + d * 2) as [
      number,
      number,
      number,
    ]
    const [x, y] = free.sceneToScreen(point)
    const m = free.viewProj
    const clip = [0, 1, 2, 3].map(
      (r) => m[r]! * point[0] + m[4 + r]! * point[1] + m[8 + r]! * point[2] + m[12 + r]!,
    )

    expect(ahead.origin).toEqual([3, 1, 2])
    expect(x).toBeCloseTo(WIDTH / 2 + view.panX, 3)
    expect(y).toBeCloseTo(HEIGHT / 2 + view.panY, 3)
    expect(clip[2]! / clip[3]!).toBeGreaterThan(0)
    expect(clip[2]! / clip[3]!).toBeLessThan(1)
  })

  test("wide bounds stay in depth range from the orbit and from a free camera", () => {
    const wide = createScene(
      { schematic: "./empty.nbt", program: (builder) => builder.usePerspective() },
      { ...template, size: new BlockPos(3072, 16, 16) },
      resources,
    )
    wide.begin()
    const orbit = computeCamera(wide, WIDTH, HEIGHT, 0)
    const free = computeCamera(wide, WIDTH, HEIGHT, 0, {
      ...view,
      yaw: 0,
      pitch: 0,
      eye: orbit.rayThrough(WIDTH / 2, HEIGHT / 2).origin,
    })
    for (const { viewProj: m } of [orbit, free]) {
      for (const x of [0, 3072]) {
        const [depth, w] = [2, 3].map((r) => m[r]! * x + m[4 + r]! * 8 + m[8 + r]! * 8 + m[12 + r]!)
        expect(w!).toBeGreaterThan(0)
        expect(depth! / w!).toBeGreaterThan(0)
        expect(depth! / w!).toBeLessThan(1)
      }
    }
  })
})

test("the orthographic ray through a projected point passes through it", () => {
  const point = [1.25, 0.5, 3.75] as const
  const [x, y] = camera.sceneToScreen(point)

  expect(offRay(camera.rayThrough(x, y), point)).toBeLessThan(1e-4)
})
