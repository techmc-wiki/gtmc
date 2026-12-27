"use client"

import { isRecord, type Pos } from "@gtmc/microtiming/wire"
import { ScrollArea, ScrollAreaViewport } from "@ui-sdk/react/scroll-area"
import { ChevronDown } from "lucide-react"
import { useTranslations } from "next-intl"
import type { ReactNode } from "react"

import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from "@/components/ui/shadcn/collapsible"
import type { PlaygroundProblem } from "@/lib/microtiming/playground"
import { playgroundAdvice } from "@/lib/microtiming/playground-advice"

type Failure = Exclude<PlaygroundProblem, string>

function ReportScroll({ label, children }: { label: string; children: ReactNode }) {
  return (
    <ScrollArea>
      <ScrollAreaViewport
        render={<section />}
        tabIndex={0}
        aria-label={label}
        className="focus-ring max-h-64 overflow-auto">
        {children}
      </ScrollAreaViewport>
    </ScrollArea>
  )
}

function isBlock(value: unknown): value is { block: string; count: number; at: Pos } {
  return (
    isRecord(value) &&
    typeof value.block === "string" &&
    typeof value.count === "number" &&
    Array.isArray(value.at) &&
    value.at.length === 3 &&
    value.at.every(Number.isInteger)
  )
}

function Diagnostic({ failure }: { failure: Failure }) {
  const t = useTranslations("MicrotimingPlayground")
  const { message, details } = failure
  const raw = JSON.stringify(
    details,
    (_, value: unknown) => (typeof value === "bigint" ? String(value) : value),
    2,
  )

  return (
    <ReportScroll label={t("details")}>
      <pre className="mono-label wrap-anywhere whitespace-pre-wrap">
        {message}
        {raw === "{}" ? null : `\n${raw}`}
      </pre>
    </ReportScroll>
  )
}

export function PlaygroundReport({
  problem,
  onSelectBlock,
}: {
  problem: PlaygroundProblem
  /** Turns every listed block into a button. */
  onSelectBlock?: (at: Pos) => void
}) {
  const t = useTranslations("MicrotimingPlayground")
  const failure = typeof problem === "string" ? null : problem
  const blocks = failure?.details.blocks
  const hasBlocks = Array.isArray(blocks) && blocks.length > 0 && blocks.every(isBlock)

  return (
    <div className="border-destructive/40 bg-destructive/10 min-w-0 space-y-2 border p-4">
      <p role="alert" className="type-ui text-destructive">
        {t(playgroundAdvice(problem))}
      </p>
      {hasBlocks ? (
        <ReportScroll label={t("unsupported")}>
          <ul className="mono-label space-y-1">
            {blocks.map(({ block, count, at }) => {
              const content = (
                <>
                  <bdi className="wrap-anywhere">{block}</bdi>
                  <span>×{count}</span>
                  <span>({at.join(", ")})</span>
                </>
              )
              return onSelectBlock ? (
                <li key={block}>
                  <button
                    type="button"
                    className="focus-ring hover:bg-accent/25 flex min-h-11 w-full flex-wrap items-center gap-x-4 text-start"
                    onClick={() => onSelectBlock(at)}>
                    {content}
                  </button>
                </li>
              ) : (
                <li key={block} className="flex flex-wrap gap-x-4">
                  {content}
                </li>
              )
            })}
          </ul>
        </ReportScroll>
      ) : null}
      {failure ? (
        <Collapsible key={failure.code} defaultOpen={!hasBlocks}>
          <CollapsibleTrigger className="focus-ring type-ui group flex min-h-11 items-center gap-2">
            <ChevronDown aria-hidden className="size-4 group-aria-expanded:rotate-180" />
            {t("details")}
            <code className="mono-label wrap-anywhere">{failure.code}</code>
          </CollapsibleTrigger>
          <CollapsiblePanel>
            <Diagnostic failure={failure} />
          </CollapsiblePanel>
        </Collapsible>
      ) : null}
    </div>
  )
}
