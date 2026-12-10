"use client"

import { ChevronRight } from "lucide-react"
import { Fragment, type ReactNode } from "react"

import { cn } from "@/lib/cn"
import type { NodeAction, NodePolicy, RandomTickOffer } from "@/lib/ponder/sim/graph"
import type { Phase, TrailEdge } from "@/lib/ponder/sim/playback"

type Translate = (key: string, fallback: string, values?: Record<string, string | number>) => string

export interface RouteBarProps {
  trail: readonly TrailEdge[]
  phase: Phase
  playing: boolean
  policy: NodePolicy | null
  label: Translate
  onAction: (action: NodeAction) => void
  onRandomTick: (offer: RandomTickOffer) => void
  onRestart: () => void
}

const ROUTE_EDGE_BUTTON =
  "border-tech-line text-tech-main-dark flex min-h-7 items-baseline gap-2 border px-2 py-0.5 text-left text-sm hover:border-tech-signal hover:text-tech-signal disabled:cursor-default disabled:opacity-45 disabled:hover:border-tech-line disabled:hover:text-tech-main-dark"
const ROUTE_EDGE_SUFFIX = "text-tech-main/55 ml-auto shrink-0 font-mono text-xs"

/** The manifest graph in the large: the walked path and the current node's edges. */
export function RouteBar(props: RouteBarProps) {
  const { trail, phase, playing, policy, label } = props
  const arrived = phase !== "playing"
  const ending =
    phase === "finished" || phase === "failed" || (phase === "waiting" && policy?.kind === "stop")
  // Nothing walked yet: the strip would be a lone start dot in an empty band, so only the
  // choices show, as a single row of next edges.
  const walked = trail.length > 0

  return (
    <section
      className={cn(
        "border-tech-line flex flex-col border-t",
        walked && "@2xl:min-h-20 @2xl:flex-row @2xl:items-stretch",
      )}>
      {walked ? (
        <>
          <span className="text-tech-main/60 flex h-8 w-full shrink-0 items-center pl-3 font-mono text-xs tracking-[0.06em] uppercase @2xl:h-auto @2xl:w-14">
            {label("route.label", "Route")}
          </span>
          <RouteTrail trail={trail} playing={playing} arrived={arrived} label={label} />
        </>
      ) : null}
      <RouteChoices {...props} ending={ending} walked={walked} />
    </section>
  )
}

function RouteTrail({
  trail,
  playing,
  arrived,
  label,
}: Pick<RouteBarProps, "trail" | "playing" | "label"> & { arrived: boolean }) {
  const start = Math.max(0, trail.length - 4)
  const visible = trail.slice(start)
  const empty = trail.length === 0
  const fill = arrived ? "var(--color-tech-signal)" : "transparent"

  return (
    <div className="flex min-h-16 min-w-0 flex-1 items-center overflow-x-auto px-2">
      {start > 0 ? <span className="text-tech-main/50 px-1 font-mono text-xs">…</span> : null}
      <span
        className={cn(
          "border-tech-main-dark bg-tech-main-dark relative size-3 shrink-0 border",
          empty && "border-tech-signal",
        )}
        style={empty ? { backgroundColor: fill } : undefined}
        title={label("route.start", "Start")}
      />
      {visible.map((entry, index) => {
        const last = index === visible.length - 1
        const live = last && playing
        return (
          <Fragment key={entry.id}>
            <span className="flex w-24 shrink-0 flex-col items-stretch justify-center px-1">
              <span className="text-tech-main/65 truncate text-center font-mono text-xs">
                {entry.label}
              </span>
              <span className="flex items-center">
                <span className={cn("h-px flex-1", live ? "bg-tech-signal" : "bg-tech-main/40")} />
                <ChevronRight
                  aria-hidden
                  className={cn("-ml-1 size-3", live ? "text-tech-signal" : "text-tech-main/40")}
                />
              </span>
            </span>
            <span
              className={cn(
                "border-tech-main bg-tech-main relative size-3 shrink-0 border",
                last && "border-2 border-tech-signal",
              )}
              style={last ? { backgroundColor: fill } : undefined}
            />
          </Fragment>
        )
      })}
    </div>
  )
}

/** One line, one style: what the node is doing, so the row never moves between states. */
function statusOf(phase: Phase, label: Translate): string {
  switch (phase) {
    case "waiting":
      return label("status.waitingInput", "Waiting for input")
    case "playing":
      return label("route.afterRun", "After this run")
    case "finished":
      return label("status.finished", "The simulation has finished")
    case "failed":
      return ""
  }
}

function RouteChoices({
  ending,
  walked,
  ...props
}: RouteBarProps & { ending: boolean; walked: boolean }) {
  const { phase, policy, label } = props
  let body: ReactNode = null
  if (ending) body = <RouteEnd {...props} />
  else if (policy?.kind === "actions") body = <RouteActions {...props} actions={policy.actions} />
  else if (policy?.kind === "random") {
    body = (
      <>
        {policy.choices.map((choice) => (
          <button key={choice.branchId} type="button" className={ROUTE_EDGE_BUTTON} disabled>
            <span>{label("route.random", "random")}</span>
            <span className={ROUTE_EDGE_SUFFIX}>{Math.round(choice.weight * 100)}%</span>
          </button>
        ))}
      </>
    )
  } else if (policy?.kind === "next") {
    body = (
      <button type="button" className={ROUTE_EDGE_BUTTON} disabled>
        <span>{label("route.auto", "auto")}</span>
        <ChevronRight aria-hidden className="text-tech-main/50 ml-auto size-3.5" />
      </button>
    )
  }

  return (
    <div
      className={cn(
        "border-tech-line flex w-full shrink-0 px-3 py-2",
        walked
          ? "max-h-56 flex-col gap-1 overflow-y-auto border-t @2xl:w-80 @2xl:border-t-0 @2xl:border-l"
          : "flex-row flex-wrap items-center gap-2",
      )}>
      <span className="text-tech-main/55 min-h-4 shrink-0 truncate font-mono text-xs leading-4">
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
        <button
          key={action.action}
          type="button"
          className={ROUTE_EDGE_BUTTON}
          disabled={!canInteract}
          title={`(${action.at.join(", ")})`}
          onClick={() => onAction(action)}>
          <span className="truncate">{action.action}</span>
        </button>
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
      <button type="button" className={ROUTE_EDGE_BUTTON} onClick={onRestart}>
        {label("route.runAgain", "Run again")}
      </button>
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
    <button
      type="button"
      className={ROUTE_EDGE_BUTTON}
      disabled={disabled}
      onClick={() => onRandomTick(offer)}>
      <span className="truncate">
        {label("randomTick", "Random tick (~{gt} gt)", { gt: offer.waitGt })}
      </span>
    </button>
  )
}
