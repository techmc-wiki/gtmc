import { mergeProps, renderElement, type RenderProp } from "@ui-sdk/react/primitive"
import { cva, type VariantProps } from "class-variance-authority"
import * as React from "react"

import { cn } from "@/lib/cn"

const badgeVariants = cva(
  "inline-flex mono-label w-fit shrink-0 items-center justify-center gap-1 overflow-hidden rounded-none border px-2 py-0.5 whitespace-nowrap transition-[color,box-shadow] focus-ring [&>svg]:pointer-events-none [&>svg]:size-3",
  {
    variants: {
      variant: {
        default: "border-transparent bg-transparent text-foreground",
        secondary: "border-transparent bg-secondary text-secondary-foreground",
        destructive:
          "border-destructive/40 bg-destructive/10 text-destructive [a&]:hover:bg-destructive/20",
        outline: "border-border text-foreground",
        ghost: "border-transparent bg-transparent text-foreground",
        link: "text-primary underline-offset-4 hover:underline",
        pending: "border-warning/40 bg-warning/10 text-warning [a&]:hover:bg-warning/20",
        "in-progress": "border-tech-signal/40 bg-tech-signal/10 text-foreground",
        success: "border-success/40 bg-success/10 text-success [a&]:hover:bg-success/20",
        neutral: "border-border-strong bg-accent/25 text-muted-foreground",
        signal: "border-tech-signal/40 bg-tech-signal/10 text-foreground",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
)

function Badge({
  className,
  variant = "default",
  render,
  ...props
}: React.ComponentProps<"span"> & { render?: RenderProp } & VariantProps<typeof badgeVariants>) {
  return renderElement(
    "span",
    mergeProps(
      { "data-slot": "badge", "data-variant": variant },
      {
        className: cn(badgeVariants({ variant }), className),
      },
      props,
    ),
    render,
  )
}

export { Badge }
