"use client"

import { Toaster } from "@/components/ui/shadcn/sonner"
import { useTheme } from "@/lib/theme"

export function SiteToaster() {
  const { resolvedTheme } = useTheme()
  return <Toaster theme={resolvedTheme} />
}
