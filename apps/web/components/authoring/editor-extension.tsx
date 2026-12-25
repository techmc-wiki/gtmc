"use client"

import { ArrowUpRight } from "lucide-react"
import type { ComponentProps } from "react"

import { CopyButton } from "@/components/ui/copy-button"
import { Button } from "@/components/ui/shadcn/button"

interface EditorLinkProps {
  href: string
  label: string
  variant?: ComponentProps<typeof Button>["variant"]
}

export function EditorLink({ href, label, variant }: EditorLinkProps) {
  return (
    <Button
      variant={variant}
      render={<a href={href} target="_blank" rel="noopener noreferrer" aria-label={label} />}>
      {label}
      <ArrowUpRight aria-hidden="true" />
    </Button>
  )
}

export function MarketplaceLink({ extensionId, label }: { extensionId: string; label: string }) {
  return (
    <EditorLink
      href={`https://marketplace.visualstudio.com/items?itemName=${extensionId}`}
      label={label}
      variant="outline"
    />
  )
}

interface ExtensionSearchProps {
  extensionId: string
  label: string
  copiedLabel: string
  failedLabel: string
}

/**
 * github.dev has no supported link that installs or preselects an extension, so
 * guides show an exact search for its Extensions view.
 */
export function ExtensionSearch({ extensionId, ...labels }: ExtensionSearchProps) {
  const search = `@id:${extensionId}`

  return (
    <div className="bg-field mt-2 flex w-fit max-w-full items-center border pl-3">
      <code className="type-ui min-w-0 font-mono wrap-anywhere">{search}</code>
      <CopyButton getValue={() => search} {...labels} />
    </div>
  )
}
