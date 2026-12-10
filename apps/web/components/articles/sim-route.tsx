"use client"

import { Fragment, type ReactNode } from "react"

import { Badge } from "@/components/ui/shadcn/badge"
import {
  Breadcrumb,
  BreadcrumbEllipsis,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbSeparator,
} from "@/components/ui/shadcn/breadcrumb"
import { Button } from "@/components/ui/shadcn/button"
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
    <Breadcrumb
      aria-label={label("route.label", "Route")}
      className="flex min-h-16 min-w-0 flex-1 items-center overflow-x-auto px-2">
      <BreadcrumbList className="flex-nowrap gap-1.5">
        {start > 0 ? (
          <>
            <BreadcrumbItem>
              <BreadcrumbEllipsis className="size-5" />
            </BreadcrumbItem>
            <BreadcrumbSeparator />
          </>
        ) : null}
        <BreadcrumbItem>
          <span className="sr-only">{label("route.start", "Start")}</span>
          <span
            className={cn(
              "border-tech-main-dark bg-tech-main-dark size-3 shrink-0 border",
              empty && "border-tech-signal",
            )}
            style={empty ? { backgroundColor: fill } : undefined}
          />
        </BreadcrumbItem>
        {visible.map((entry, index) => {
          const last = index === visible.length - 1
          const live = last && playing
          return (
            <Fragment key={entry.id}>
              <BreadcrumbSeparator className={live ? "text-tech-signal" : "text-tech-main/40"} />
              <BreadcrumbItem aria-current={last ? "page" : undefined}>
                <span
                  className={cn(
                    "max-w-24 truncate font-mono text-xs",
                    live ? "text-tech-signal" : "text-tech-main/65",
                  )}>
                  {entry.label}
                </span>
                <span
                  className={cn(
                    "border-tech-main bg-tech-main size-3 shrink-0 border",
                    last && "border-2 border-tech-signal",
                  )}
                  style={last ? { backgroundColor: fill } : undefined}
                />
              </BreadcrumbItem>
            </Fragment>
          )
        })}
      </BreadcrumbList>
    </Breadcrumb>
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
          <Badge key={choice.branchId} variant="neutral">
            {label("route.random", "random")} {Math.round(choice.weight * 100)}%
          </Badge>
        ))}
      </>
    )
  } else if (policy?.kind === "next") {
    body = <Badge variant="neutral">{label("route.auto", "auto")}</Badge>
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
