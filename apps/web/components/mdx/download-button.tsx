import { ArrowDownToLine } from "lucide-react"
import * as React from "react"

import { Button } from "@/components/ui/shadcn/button"

/** Primary download button wired to the R2-hosted PDF asset. */
export function DownloadButton({
  filename,
  unavailableNote,
  children,
}: {
  filename: string
  unavailableNote: React.ReactNode
  children: React.ReactNode
}) {
  const baseUrl = process.env.NEXT_PUBLIC_PDF_BASE_URL?.trim().replace(/\/+$/, "")

  if (!baseUrl) {
    return (
      <div className="space-y-2">
        <Button className="w-full sm:w-auto" disabled aria-disabled="true">
          <ArrowDownToLine aria-hidden="true" />
          {children}
        </Button>
        <p className="text-muted-foreground font-mono text-xs tracking-wide">{unavailableNote}</p>
      </div>
    )
  }

  return (
    <Button
      className="w-full sm:w-auto"
      render={
        <a href={`${baseUrl}/${filename}`} download>
          <ArrowDownToLine aria-hidden="true" />
          {children}
        </a>
      }
    />
  )
}
