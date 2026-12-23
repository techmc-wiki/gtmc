/**
 * Block-space geometry for the schematic viewer.
 *
 * World block (x, y, z) is the unit cube [x, x+1] × [y, y+1] × [z, z+1], so
 * integer world coordinates are block boundaries. Boxes here are inclusive
 * block coordinates, the same convention as `Schematic.tightBoundsMin/Max`.
 */
export interface BlockBox {
  minX: number
  minY: number
  minZ: number
  maxX: number
  maxY: number
  maxZ: number
}

/** `null` shows every layer. `y` is a world block coordinate inside the box. */
export type LayerFilter = { mode: "single" | "below"; y: number } | null

export type Vec3 = [x: number, y: number, z: number]

export function layerSliceBox(box: BlockBox, filter: LayerFilter): BlockBox {
  if (!filter) return box
  const y = clampLayer(box, filter.y)
  return { ...box, minY: filter.mode === "single" ? y : box.minY, maxY: y }
}

export function clampLayer(box: BlockBox, y: number): number {
  return Math.min(box.maxY, Math.max(box.minY, Math.round(y)))
}

export function layerFilterKey(filter: LayerFilter): string {
  return filter ? `${filter.mode}:${filter.y}` : "all"
}

/**
 * Unit grid under the box's bottom layer, `margin` blocks wider on each side.
 * Returns `LineSegments` vertex pairs; every line lies on an integer x or z.
 */
export function gridSegments(box: BlockBox, margin: number): Float32Array {
  const x0 = box.minX - margin
  const x1 = box.maxX + 1 + margin
  const z0 = box.minZ - margin
  const z1 = box.maxZ + 1 + margin
  const y = box.minY
  const lineCount = x1 - x0 + 1 + (z1 - z0 + 1)
  const positions = new Float32Array(lineCount * 6)

  let offset = 0
  for (let x = x0; x <= x1; x++) {
    positions.set([x, y, z0, x, y, z1], offset)
    offset += 6
  }
  for (let z = z0; z <= z1; z++) {
    positions.set([x0, y, z, x1, y, z], offset)
    offset += 6
  }
  return positions
}

/**
 * Camera placement that fits the whole box in a perspective view with vertical
 * field of view `fovDeg` and width / height `aspect`. The narrower axis decides
 * the distance, so a portrait canvas does not crop the model sideways.
 */
export function frameBox(
  box: BlockBox,
  fovDeg: number,
  aspect = 1,
): { target: Vec3; position: Vec3; distance: number } {
  const sizeX = box.maxX - box.minX + 1
  const sizeY = box.maxY - box.minY + 1
  const sizeZ = box.maxZ - box.minZ + 1
  const target: Vec3 = [box.minX + sizeX / 2, box.minY + sizeY / 2, box.minZ + sizeZ / 2]
  const radius = Math.hypot(sizeX, sizeY, sizeZ) / 2
  const halfVertical = (fovDeg * Math.PI) / 360
  const halfHorizontal = Math.atan(Math.tan(halfVertical) * aspect)
  const distance = (radius / Math.sin(Math.min(halfVertical, halfHorizontal))) * 1.05
  // Isometric-ish view from the south-east, looking slightly down.
  const direction = Math.hypot(1, 0.8, 1)
  const position: Vec3 = [
    target[0] + (distance * 1) / direction,
    target[1] + (distance * 0.8) / direction,
    target[2] + (distance * 1) / direction,
  ]
  return { target, position, distance }
}
