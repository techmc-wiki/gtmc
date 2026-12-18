import type { ReactNode } from "react"

import { cn } from "@/lib/cn"
import type { MarkdownComponentProps } from "@/lib/markdown/component-types"

import { HeadingAnchor } from "./heading-anchor"

interface H1ComponentProps extends MarkdownComponentProps {
  action?: ReactNode
}

function advancedDataAttribute(value: unknown) {
  return value === "true" ? "true" : undefined
}

export function H1Component({
  id,
  children,
  "data-advanced": dataAdvanced,
  action,
}: H1ComponentProps) {
  return (
    <h1
      id={id}
      data-advanced={advancedDataAttribute(dataAdvanced)}
      className={cn(
        "display-title group border-foreground/60 target:animate-target-blink target:border-info text-foreground relative mt-8 mb-5 border-b-2 pb-3 text-2xl leading-tight font-semibold text-balance sm:text-3xl lg:text-4xl",
        action && "flex items-start gap-4",
      )}>
      {action ? <span className="min-w-0 flex-1">{children}</span> : children}
      {action}
    </h1>
  )
}

export function H2Component({
  id,
  children,
  "data-advanced": dataAdvanced,
}: MarkdownComponentProps) {
  return (
    <h2
      id={id}
      data-advanced={advancedDataAttribute(dataAdvanced)}
      className={cn(
        "display-title group border-border-strong target:animate-target-blink target:border-info text-foreground relative mt-10 mb-4 block w-fit max-w-full border-b pr-8 pb-2 text-2xl leading-tight font-semibold text-balance",
        id && "max-lg:pr-11",
      )}>
      {id && <HeadingAnchor id={id} />}
      {children}
    </h2>
  )
}

export function H3Component({
  id,
  children,
  "data-advanced": dataAdvanced,
}: MarkdownComponentProps) {
  return (
    <h3
      id={id}
      data-advanced={advancedDataAttribute(dataAdvanced)}
      className={cn(
        "display-title group border-info target:animate-target-blink text-foreground relative mt-7 mb-3 border-l-2 pl-3 text-xl leading-snug font-semibold text-balance",
        id && "max-lg:pr-11",
      )}>
      {id && <HeadingAnchor id={id} />}
      {children}
    </h3>
  )
}
