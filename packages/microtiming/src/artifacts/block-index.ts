import type { Graph } from "../graph/build"
import type { Blueprint } from "../import/litematic"
import type { BlockIndexes, Pos } from "../wire"

export function indexTraceBlocks(graph: Graph, blueprint: Blueprint, [x, y, z]: Pos): BlockIndexes {
  const result: BlockIndexes = {}
  const indexed = new Set<string>()
  function mentionB(pos: Pos | null) {
    if (!pos) return
    const sx = pos[0] - x
    const sy = pos[1] - y
    const sz = pos[2] - z
    const key = `${sx},${sy},${sz}`
    if (indexed.has(key)) return
    for (const region of blueprint.regions) {
      const rx = sx - region.min[0]
      const ry = sy - region.min[1]
      const rz = sz - region.min[2]
      if (
        rx < 0 ||
        rx >= region.size[0] ||
        ry < 0 ||
        ry >= region.size[1] ||
        rz < 0 ||
        rz >= region.size[2]
      ) {
        continue
      }
      const { name } = region.palette[region.paletteIndex(rx, ry, rz)]!
      const type = name.includes(":") ? name : `minecraft:${name}`
      if (
        type !== "minecraft:air" &&
        type !== "minecraft:cave_air" &&
        type !== "minecraft:void_air"
      ) {
        ;(result[type] ??= []).push([sx, sy, sz])
      }
      indexed.add(key)
      return
    }
  }

  // buildGraph appends edges in BFS order, sorting each root's outgoing edges by action ID.
  for (const { tracks } of graph.edges) {
    const { events } = "track" in tracks ? tracks.track : tracks.lower
    for (const frame of [events.entryFrame, ...events.frames]) {
      for (const e of frame) {
        mentionB(e.targetPos)
        mentionB(e.sourcePos)
        if ("neighborPos" in e) mentionB(e.neighborPos)
        if ("item" in e && e.item && "pos" in e.item) mentionB(e.item.pos)
        if ("key" in e) mentionB(e.key.pos)
        if ("updateCore" in e) mentionB(e.updateCore)
        if ("targets" in e) for (const target of e.targets) mentionB(target)
      }
    }
  }
  return result
}
