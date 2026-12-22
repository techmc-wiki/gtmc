"use client"

import * as TooltipPrimitive from "@ui-sdk/react/tooltip"
import * as React from "react"

import { cn } from "@/lib/cn"

function Tooltip({ delay = 350, ...props }: React.ComponentProps<typeof TooltipPrimitive.Tooltip>) {
  return <TooltipPrimitive.Tooltip delay={delay} {...props} />
}

function TooltipTrigger(props: React.ComponentProps<typeof TooltipPrimitive.TooltipTrigger>) {
  return <TooltipPrimitive.TooltipTrigger data-slot="tooltip-trigger" {...props} />
}

function TooltipContent({
  className,
  sideOffset = 6,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.TooltipContent>) {
  return (
    <TooltipPrimitive.TooltipContent
      data-slot="tooltip-content"
      sideOffset={sideOffset}
      className={cn(
        "t-tooltip bg-foreground text-background max-w-64 px-2.5 py-1.5 mono-label leading-relaxed shadow-sm",
        className,
      )}
      {...props}
    />
  )
}

export { Tooltip, TooltipTrigger, TooltipContent }
