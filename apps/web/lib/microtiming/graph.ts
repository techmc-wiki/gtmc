import type { SimPublication } from "@gtmc/microtiming/ponder"
import type {
  ActionType,
  DoorHalf,
  GraphManifest,
  Pos,
  Sha,
  WeightedBranch,
} from "@gtmc/microtiming/wire"

import { lowerHalfOf } from "./pick"

/** One clickable action at a node: the block to click and the branch it selects. */
export interface NodeAction {
  /** Manifest action id, for example `lever`. */
  readonly action: string
  /** Branch the action selects. */
  readonly branchId: Sha
  /** Node the selected branch ends at. */
  readonly to: Sha
  /** Position of the clicked block; for a door, its lower half. */
  readonly at: Pos
  /** Manifest action kind; doors are the only actions that span two cells. */
  readonly type?: ActionType
  /** Declared door half; absent means the reader may click either half. */
  readonly half?: DoorHalf
}

/** One published random outcome: the branch, the node it ends at, and its probability. */
export interface WeightedChoice {
  readonly branchId: Sha
  readonly to: Sha
  readonly weight: number
}

/** Random ticks a resting node offers: after about `waitGt` idle game ticks, one choice plays. */
export interface RandomTickOffer {
  readonly waitGt: number
  readonly choices: WeightedChoice[]
}

/** What the graph state machine may do once the scene rests at a node. */
export type NodePolicy =
  | {
      readonly kind: "actions"
      readonly actions: NodeAction[]
      readonly randomTicks?: RandomTickOffer
    }
  | { readonly kind: "next"; readonly branchId: Sha; readonly to: Sha }
  | { readonly kind: "random"; readonly choices: WeightedChoice[] }
  | { readonly kind: "stop"; readonly randomTicks?: RandomTickOffer }

function choicesOf(manifest: GraphManifest, weighted: readonly WeightedBranch[]) {
  return weighted.map(({ branch, weight }): WeightedChoice => {
    const target = manifest.branches[branch]
    if (!target) throw new Error(`publication: unknown branch ${branch}`)
    return { branchId: branch, to: target.targetNodeId, weight }
  })
}

function offerOf(
  manifest: GraphManifest,
  node: { randomTicks?: { waitGt: number; branches: WeightedBranch[] } },
): { randomTicks?: RandomTickOffer } {
  if (!node.randomTicks) return {}
  const { waitGt, branches } = node.randomTicks
  return { randomTicks: { waitGt, choices: choicesOf(manifest, branches) } }
}

/**
 * Picks one choice by weight. `roll` is in `[0, 1)` (`Math.random()` in the viewer); the last
 * choice absorbs floating-point drift so a roll close to 1 still lands.
 */
export function pickChoice(choices: readonly WeightedChoice[], roll: number): WeightedChoice {
  let rest = roll
  for (const choice of choices) {
    rest -= choice.weight
    if (rest < 0) return choice
  }
  const last = choices.at(-1)
  if (!last) throw new Error("publication: random node without outcomes")
  return last
}

/**
 * Resolves a manifest node into the interaction the viewer offers there.
 *
 * Action entries are ordered by action id so the waiting-state hint and the
 * click targets are deterministic for a given publication.
 */
export function policyOf(
  { manifest, nodeCells }: Pick<SimPublication, "manifest" | "nodeCells">,
  nodeId: Sha,
): NodePolicy {
  const node = manifest.nodes[nodeId]
  if (!node) throw new Error(`publication: unknown node ${nodeId}`)

  if ("on" in node) {
    const entries = Object.entries(node.on).toSorted(([left], [right]) =>
      left < right ? -1 : left > right ? 1 : 0,
    )
    const cells = nodeCells.get(nodeId) ?? []
    const actions: NodeAction[] = []
    for (const [action, branchId] of entries) {
      const declaration = manifest.actions[action]
      if (!declaration) throw new Error(`publication: unknown action ${action}`)
      const branch = manifest.branches[branchId]
      if (!branch) throw new Error(`publication: unknown branch ${branchId}`)
      actions.push({
        action,
        branchId,
        to: branch.targetNodeId,
        at: declaration.type === "door" ? lowerHalfOf(cells, declaration.at) : declaration.at,
        type: declaration.type,
        ...(declaration.type === "door" && declaration.half !== undefined
          ? { half: declaration.half }
          : {}),
      })
    }
    return { kind: "actions", actions, ...offerOf(manifest, node) }
  }

  if ("next" in node) {
    const branch = manifest.branches[node.next]
    if (!branch) throw new Error(`publication: unknown branch ${node.next}`)
    return { kind: "next", branchId: node.next, to: branch.targetNodeId }
  }

  if ("random" in node) return { kind: "random", choices: choicesOf(manifest, node.random) }

  return { kind: "stop", ...offerOf(manifest, node) }
}
