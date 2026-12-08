"use client"

import dynamic from "next/dynamic"
import * as React from "react"

const FooterWordmark = dynamic(
  () => import("@/components/layout/footer-wordmark").then((module) => module.FooterWordmark),
  { ssr: false },
)

/** Keeps the particle renderer out of the initial chunks until the footer nears the viewport. */
export function FooterWordmarkLazy() {
  const anchorRef = React.useRef<HTMLDivElement>(null)
  const [visible, setVisible] = React.useState(false)

  React.useEffect(() => {
    if (visible) return
    const anchor = anchorRef.current
    if (!anchor) return
    if (typeof IntersectionObserver === "undefined") {
      const timer = window.setTimeout(() => setVisible(true), 0)
      return () => window.clearTimeout(timer)
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true)
          observer.disconnect()
        }
      },
      { rootMargin: "400px 0px" },
    )
    observer.observe(anchor)
    return () => observer.disconnect()
  }, [visible])

  return (
    <div aria-hidden="true" className="bg-tech-bg relative w-full overflow-hidden select-none">
      <div className="@container mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8">
        <div ref={anchorRef} className="relative h-[28cqi] max-h-85 min-h-47.5 w-full">
          {visible ? <FooterWordmark /> : null}
        </div>
      </div>
    </div>
  )
}
