import type { ReactNode } from "react"

import { SITE_SCROLL_ROOT_ID } from "@/hooks/site-scroll-root"

export function ScrollRoot({ children }: { children: ReactNode }) {
  return (
    <div
      id={SITE_SCROLL_ROOT_ID}
      className="site-scroll-root h-dvh min-h-0 w-full overflow-x-hidden overflow-y-auto [scroll-timeline:--site-scroll_block] motion-safe:scroll-smooth">
      <div className="flex min-h-full flex-col">{children}</div>
    </div>
  )
}
