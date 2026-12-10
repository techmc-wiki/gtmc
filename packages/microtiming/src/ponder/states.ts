import { parseBlockState, type PonderResources } from "@gtmc/ponder"

import type { Pos } from "../wire"
import type { SimPublication } from "./publication"

type UnsupportedState = { state: string; pos: Pos; where: string }

/**
 * Rejects publication states the ponder registry cannot render.
 *
 * Simulator states use vanilla 1.21.5 ids; the baked ponder registry is a
 * different snapshot and may miss blocks or properties. Every distinct state is
 * parsed once, and one error reports the first ten distinct failures with a
 * place to look.
 */
export function assertStatesSupported(
  publication: SimPublication,
  resources: PonderResources,
): void {
  const parsed = new Set<string>()
  const failures: UnsupportedState[] = []

  const check = (state: string | null, pos: Pos, where: string): void => {
    if (state === null) return
    // A distinct state is parsed at most once; its first failing position is the report.
    if (parsed.has(state)) return
    try {
      parseBlockState(state, resources)
    } catch {
      failures.push({ state, pos, where })
    }
    parsed.add(state)
  }

  for (const [nodeId, cells] of publication.nodeCells) {
    for (const cell of cells) check(cell.state, cell.pos, `node ${nodeId}`)
  }

  for (const [branchId, cores] of publication.branchCores) {
    for (const [half, core] of [
      ["lower", cores.lower],
      ["upper", cores.upper],
    ] as const) {
      if (core === null) continue
      for (const frame of [core.entryFrame, ...core.frames]) {
        for (const change of frame.delta) {
          check(change.state, change.pos, `branch ${branchId} ${half} delta`)
          if (change.renderData) {
            check(change.renderData.pushedState, change.pos, `branch ${branchId} ${half} pushed`)
          }
        }
        for (const change of frame.writes) {
          check(change.state, change.pos, `branch ${branchId} ${half} write`)
          if (change.renderData) {
            check(change.renderData.pushedState, change.pos, `branch ${branchId} ${half} pushed`)
          }
        }
      }
    }
  }

  if (failures.length === 0) return
  const listed = failures
    .slice(0, 10)
    .map((failure) => `${failure.state} (${failure.pos.join(", ")}, ${failure.where})`)
  const rest = failures.length > 10 ? ` and ${failures.length - 10} more` : ""
  throw new Error(
    `publication at ${publication.root}: unsupported block states: ${listed.join("; ")}${rest}`,
  )
}
