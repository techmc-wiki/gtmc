import type { ActionType, DoorHalf, InteractionManifest, Pos, Sha } from "@gtmc/microtiming/wire"

/** One clickable action at a node: the block to click and the branch it selects. */
export interface NodeAction {
  /** Manifest action id, for example `lever`. */
  readonly action: string
  /** Branch the action selects. */
  readonly branchId: Sha
  /** Node the selected branch ends at. */
  readonly to: Sha
  /** Declared position of the clicked block. */
  readonly at: Pos
  /** Manifest action kind; doors are the only actions that span two cells. */
  readonly type?: ActionType
  /** Declared door half; absent means the reader may click either half. */
  readonly half?: DoorHalf
}

/** What the graph state machine may do once the scene rests at a node. */
export type NodePolicy =
  | { readonly kind: "actions"; readonly actions: NodeAction[] }
  | { readonly kind: "next"; readonly branchId: Sha; readonly to: Sha }
  | { readonly kind: "stop" }

/**
 * Resolves a manifest node into the interaction the viewer offers there.
 *
 * Action entries are ordered by action id so the waiting-state hint and the
 * click targets are deterministic for a given publication.
 */
export function policyOf(manifest: InteractionManifest, nodeId: Sha): NodePolicy {
  const node = manifest.nodes[nodeId]
  if (!node) throw new Error(`publication: unknown node ${nodeId}`)

  if ("on" in node) {
    const entries = Object.entries(node.on).sort(([left], [right]) =>
      left < right ? -1 : left > right ? 1 : 0,
    )
    const actions = entries.map(([action, branchId]): NodeAction => {
      const declaration = manifest.actions[action]
      if (!declaration) throw new Error(`publication: unknown action ${action}`)
      const branch = manifest.branches[branchId]
      if (!branch) throw new Error(`publication: unknown branch ${branchId}`)
      return {
        action,
        branchId,
        to: branch.targetNodeId,
        at: declaration.at,
        type: declaration.type,
        ...(declaration.type === "door" && declaration.half !== undefined
          ? { half: declaration.half }
          : {}),
      }
    })
    return { kind: "actions", actions }
  }

  if ("next" in node) {
    const branch = manifest.branches[node.next]
    if (!branch) throw new Error(`publication: unknown branch ${node.next}`)
    return { kind: "next", branchId: node.next, to: branch.targetNodeId }
  }

  return { kind: "stop" }
}
