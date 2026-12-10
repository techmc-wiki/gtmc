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
        "inline-flex items-center gap-2 rounded-none bg-transparent p-0 text-tech-main",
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
        "font-sans flex min-h-8 cursor-pointer items-center justify-center gap-1.5 rounded-none border px-3 py-2 text-sm font-medium transition-colors duration-200 select-none outline-none focus-visible:outline-tech-main focus-visible:outline-2 focus-visible:outline-offset-2 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        "border-tech-main/40 bg-tech-main/5 text-tech-main hover:border-tech-main/60 hover:bg-tech-main/10",
        "data-[selected]:border-tech-main-dark data-[selected]:bg-tech-main-dark data-[selected]:text-tech-bg",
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
      className={cn(
        "flex-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
        className,
      )}
      {...props}
    />
  )
}

export { Tabs, TabsList, TabsTrigger, TabsContent }
