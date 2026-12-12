import * as React from "react"

import { cn } from "@/lib/cn"

function Kbd({ className, ...props }: React.ComponentProps<"kbd">) {
  return (
    <kbd
      data-slot="kbd"
      className={cn(
        "mono-label inline-flex h-5 min-w-5 shrink-0 items-center justify-center gap-1 overflow-hidden rounded-none border border-border px-1 leading-none text-muted-foreground whitespace-nowrap select-none [&>svg]:pointer-events-none [&>svg:not([class*='size-'])]:size-3",
        className,
      )}
      {...props}
    />
  )
}

function KbdGroup({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="kbd-group"
      className={cn("inline-flex items-center gap-1 whitespace-nowrap", className)}
      {...props}
    />
  )
}

export { Kbd, KbdGroup }
