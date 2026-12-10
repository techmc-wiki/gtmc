"use client"

import {
  CollapsiblePanel as CollapsiblePanelPrimitive,
  Collapsible as CollapsiblePrimitive,
  CollapsibleTrigger as CollapsibleTriggerPrimitive,
} from "@ui-sdk/react/collapsible"
import * as React from "react"

function Collapsible({ ...props }: React.ComponentProps<typeof CollapsiblePrimitive>) {
  return <CollapsiblePrimitive data-slot="collapsible" {...props} />
}

function CollapsibleTrigger({
  ...props
}: React.ComponentProps<typeof CollapsibleTriggerPrimitive>) {
  return <CollapsibleTriggerPrimitive data-slot="collapsible-trigger" {...props} />
}

function CollapsiblePanel({ ...props }: React.ComponentProps<typeof CollapsiblePanelPrimitive>) {
  return <CollapsiblePanelPrimitive data-slot="collapsible-panel" {...props} />
}

export { Collapsible, CollapsibleTrigger, CollapsiblePanel }
