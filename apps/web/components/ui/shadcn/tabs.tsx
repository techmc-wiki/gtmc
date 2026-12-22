"use client"

import * as TabsPrimitive from "@ui-sdk/react/tabs"
import * as React from "react"

import { cn } from "@/lib/cn"

function Tabs({
  className,
  orientation = "horizontal",
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Tabs>) {
  return (
    <TabsPrimitive.Tabs
      data-slot="tabs"
      orientation={orientation}
      className={cn("group/tabs flex data-[orientation=horizontal]:flex-col", className)}
      {...props}
    />
  )
}

function TabsList({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.TabsList>) {
  return (
    <TabsPrimitive.TabsList
      data-slot="tabs-list"
      className={cn(
        "inline-flex items-center gap-2 rounded-none bg-transparent p-0 text-muted-foreground",
        className,
      )}
      {...props}
    />
  )
}

function TabsTrigger({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.TabsTab>) {
  return (
    <TabsPrimitive.TabsTab
      data-slot="tabs-tab"
      className={cn(
        "type-ui flex min-h-8 cursor-pointer items-center justify-center gap-1.5 rounded-none border px-3 py-2 font-medium transition-colors duration-200 select-none focus-ring disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        "border-border bg-accent/25 text-muted-foreground hover:border-border-strong hover:bg-accent/40",
        "data-[selected]:border-foreground data-[selected]:bg-foreground data-[selected]:text-background",
        className,
      )}
      {...props}
    />
  )
}

function TabsContent({
  className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.TabsPanel>) {
  return (
    <TabsPrimitive.TabsPanel
      data-slot="tabs-panel"
      className={cn("flex-1 focus-ring", className)}
      {...props}
    />
  )
}

export { Tabs, TabsList, TabsTrigger, TabsContent }
