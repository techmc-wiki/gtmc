"use client"

import * as React from "react"

import { Button } from "@/components/ui/shadcn/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/shadcn/tooltip"
import { cn } from "@/lib/cn"

export function IconButton({
  label,
  className,
  children,
  type,
  ...props
}: Omit<React.ComponentProps<typeof Button>, "children"> & {
  label: string
  children?: React.ReactNode
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            type={type ?? "button"}
            variant="ghost"
            size="icon"
            aria-label={label}
            className={cn("hover:bg-accent hover:no-underline aria-pressed:bg-accent", className)}
            {...props}
          />
        }>
        {children}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}
