"use client"

import type { Sha } from "@gtmc/microtiming/wire"
import type { ReactNode } from "react"

import { Badge } from "@/components/ui/shadcn/badge"
import { Button } from "@/components/ui/shadcn/button"
import type { NodeAction, NodePolicy, RandomTickOffer } from "@/lib/microtiming/graph"
import type { Phase } from "@/lib/microtiming/playback"

import { MicrotimingGraph } from "./microtiming-graph"

type Translate = (key: string, fallback: string, values?: Record<string, string | number>) => string

export interface RouteBarProps {
  /** The published graph as a mermaid flowchart, current node already marked. */
  graph: string
  /** Graph node key to manifest node, for clicking a node in the diagram. */
  nodeIds?: ReadonlyMap<string, Sha>
  onSelectNode?: (node: Sha) => void
  phase: Phase
  playing: boolean
  policy: NodePolicy | null
  label: Translate
  onAction: (action: NodeAction) => void
  onRandomTick: (offer: RandomTickOffer) => void
  onRestart: () => void
}

/** The published graph on the left, the current node's edges on the right. */
export function RouteBar(props: RouteBarProps) {
  const { graph, nodeIds, onSelectNode, phase, policy, label } = props
  const ending =
    phase === "finished" || phase === "failed" || (phase === "waiting" && policy?.kind === "stop")

  return (
    <div className="flex flex-col @2xl:h-52 @2xl:flex-row @2xl:items-stretch">
      <nav aria-label={label("route.label", "Route")} className="flex min-w-0 flex-1">
        <MicrotimingGraph
          source={graph}
          nodeIds={nodeIds}
          onSelectNode={onSelectNode}
          label={label}
          className="max-h-56 min-h-16 min-w-0 flex-1"
        />
      </nav>
      <RouteChoices {...props} ending={ending} />
    </div>
  )
}

/** One line, one style: what the node is doing, so the row never moves between states. */
function statusOf(phase: Phase, label: Translate): string {
  switch (phase) {
    case "waiting":
      return label("status.waitingInput", "Choose an input")
    case "playing":
      return label("route.afterRun", "After this run")
    case "finished":
      return label("status.finished", "The simulation has finished")
    case "failed":
      return ""
  }
}

function RouteChoices({ ending, ...props }: RouteBarProps & { ending: boolean }) {
  const { phase, policy, label } = props
  let body: ReactNode = null
  if (ending) body = <RouteEnd {...props} />
  else if (policy?.kind === "actions") body = <RouteActions {...props} actions={policy.actions} />
  else if (policy?.kind === "random") {
    body = (
      <>
        {policy.choices.map((choice) => (
          <Badge key={choice.branchId} variant="neutral">
            {label("route.random", "random")} {Math.round(choice.weight * 100)}%
          </Badge>
        ))}
      </>
    )
  }

  return (
    <div className="border-border flex max-h-56 w-full shrink-0 flex-col gap-1 overflow-y-auto border-t px-3 py-2 @2xl:w-80 @2xl:border-t-0 @2xl:border-l">
      <span className="text-muted-foreground min-h-4 shrink-0 truncate font-mono text-xs leading-4">
        {statusOf(phase, label)}
      </span>
      {body}
    </div>
  )
}

function RouteActions(props: RouteBarProps & { actions: readonly NodeAction[] }) {
  const { actions, phase, playing, policy, label, onAction, onRandomTick } = props
  const canInteract = phase === "waiting" && !playing
  const offer = policy !== null && "randomTicks" in policy ? policy.randomTicks : undefined

  return (
    <>
      {actions.map((action) => (
        <Button
          key={action.action}
          type="button"
          variant="outline"
          size="xs"
          className="max-w-full justify-start"
          disabled={!canInteract}
          title={`(${action.at.join(", ")})`}
          onClick={() => onAction(action)}>
          <span className="truncate">{action.action}</span>
        </Button>
      ))}
      <RandomTickEdge
        offer={offer}
        disabled={!canInteract}
        label={label}
        onRandomTick={onRandomTick}
      />
    </>
  )
}

function RouteEnd({ playing, policy, label, onRandomTick, onRestart }: RouteBarProps) {
  const offer = policy !== null && "randomTicks" in policy ? policy.randomTicks : undefined

  return (
    <>
      <Button type="button" variant="outline" size="xs" onClick={onRestart}>
        {label("route.runAgain", "Run again")}
      </Button>
      <RandomTickEdge offer={offer} disabled={playing} label={label} onRandomTick={onRandomTick} />
    </>
  )
}

function RandomTickEdge({
  offer,
  disabled,
  label,
  onRandomTick,
}: {
  offer: RandomTickOffer | undefined
  disabled: boolean
  label: Translate
  onRandomTick: (offer: RandomTickOffer) => void
}) {
  if (!offer) return null

  return (
    <Button
      type="button"
      variant="outline"
      size="xs"
      className="max-w-full"
      disabled={disabled}
      onClick={() => onRandomTick(offer)}>
      <span className="truncate">
        {label("randomTick", "Random tick (~{gt} gt)", { gt: offer.waitGt })}
      </span>
    </Button>
  )
}
