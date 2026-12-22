import Link from "next/link"

import { ArticleLinkLabel } from "@/components/articles/article-link-label"
import type { MarkdownComponentProps } from "@/lib/markdown/component-types"

const linkStyles = {
  inCode:
    "bg-foreground/10 text-muted-foreground hover:bg-foreground hover:text-background inline-block cursor-pointer px-1 py-[0.05rem] font-mono text-[0.8em] underline transition-colors hover:no-underline",
  hasCode: "group/lc text-muted-foreground font-mono",
  text: "text-muted-foreground hover:bg-foreground hover:text-background cursor-pointer px-0.5 font-sans underline underline-offset-4 transition-colors hover:no-underline",
}

export function createAComponent(resolveHref: (href: string) => string, locale: string) {
  function AComponent({
    href = "",
    children,
    node: _node,
    "data-in-code": inCode,
    "data-has-code": hasCode,
    ...props
  }: MarkdownComponentProps) {
    const path = resolveHref(href)
    const className =
      inCode === "true"
        ? linkStyles.inCode
        : hasCode === "true"
          ? linkStyles.hasCode
          : linkStyles.text

    const localized = /^\/(?:en|zh)\//.test(path)
    const target = !localized && /^\/(?!\/)/.test(path) ? `/${locale}${path}` : path
    if (/^\/(?:(?:en|zh)\/)?articles\//.test(path)) {
      return (
        <Link href={target} className={className} {...props}>
          <ArticleLinkLabel>{children}</ArticleLinkLabel>
        </Link>
      )
    }

    return (
      <a href={target} className={className} {...props}>
        {children}
      </a>
    )
  }

  return AComponent
}
