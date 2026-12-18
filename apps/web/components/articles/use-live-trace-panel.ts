"use client"

import { useEffect, useState } from "react"

import { usePanelRef } from "@/components/ui/shadcn/resizable"

/** The trace column's open state, mirrored onto the resizable panel while expanded. */
export function useLiveTracePanel(expanded: boolean | undefined) {
  const [traceOpen, setTraceOpen] = useState(true)
  const tracePanelRef = usePanelRef()
  useEffect(() => {
    if (!expanded) return
    if (traceOpen) tracePanelRef.current?.expand()
    else tracePanelRef.current?.collapse()
  }, [expanded, traceOpen, tracePanelRef])
  return { traceOpen, setTraceOpen, tracePanelRef }
}
