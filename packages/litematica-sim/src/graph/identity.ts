import { canonicalJson, type Cell, type PistonRender } from "../wire"
import type { CheckpointRecord } from "../world/world"

function maskPitch(state: string): string {
  return state.startsWith("minecraft:note_block[")
    ? state.replace(/(\[|,)note=\d+(?=,|\])/, "$1note=0")
    : state
}

/** Mask pitch in identity only, including note blocks in transit on a piston. */
export function checkpointIdentity(record: CheckpointRecord): CheckpointRecord {
  let cells: CheckpointRecord["cells"] | undefined
  for (let i = 0; i < record.cells.length; i++) {
    const [pos, state, data] = record.cells[i]!
    const masked = maskPitch(state)
    let maskedData = data
    if (data?.[0] === "piston") {
      const pushed = maskPitch(data[1].pushed)
      if (pushed !== data[1].pushed) maskedData = ["piston", { ...data[1], pushed }]
    }
    if (masked !== state || maskedData !== data) {
      cells ??= [...record.cells]
      cells[i] = [pos, masked, maskedData]
    }
  }
  return cells ? { ...record, cells } : record
}

function maskRenderPitch(render: PistonRender) {
  const pushedState = maskPitch(render.pushedState)
  return pushedState === render.pushedState ? render : { ...render, pushedState }
}

export function sameDisplayIdentity(a: Cell, b: Cell): boolean {
  if (
    a.state !== b.state &&
    (a.state === null || b.state === null || maskPitch(a.state) !== maskPitch(b.state))
  ) {
    return false
  }
  const aRender = a.renderData
  const bRender = b.renderData
  return (
    aRender === bRender ||
    (aRender !== undefined &&
      bRender !== undefined &&
      canonicalJson(maskRenderPitch(aRender)) === canonicalJson(maskRenderPitch(bRender)))
  )
}
