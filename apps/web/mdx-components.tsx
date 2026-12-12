import type { MDXComponents } from "mdx/types"

import { AuthorGrid } from "@/components/mdx/author-grid"
import { DownloadButton } from "@/components/mdx/download-button"
import { StatCard, StatGrid } from "@/components/mdx/stats"
import { SectionTitle } from "@/components/ui/headings"

const components: MDXComponents = {
  h1: ({ children }) => (
    <h1 className="type-display text-foreground mb-4 text-balance">{children}</h1>
  ),
  h2: ({ children }) => <SectionTitle className="mt-10">{children}</SectionTitle>,
  p: ({ children }) => (
    <p className="text-muted-foreground type-ui mb-4 max-w-3xl leading-relaxed">{children}</p>
  ),
  a: ({ href, children }) => (
    <a
      href={href}
      className="text-muted-foreground hover:text-foreground decoration-border-strong hover:decoration-foreground underline underline-offset-4 transition-colors">
      {children}
    </a>
  ),
  ul: ({ children }) => (
    <ul className="text-muted-foreground type-ui mb-4 max-w-3xl space-y-2 leading-relaxed">
      {children}
    </ul>
  ),
  StatGrid,
  StatCard,
  AuthorGrid,
  DownloadButton,
}

export function useMDXComponents(): MDXComponents {
  return components
}
