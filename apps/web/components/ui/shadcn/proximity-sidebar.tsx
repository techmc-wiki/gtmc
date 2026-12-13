// Adapted from Rare UI. Copyright (c) 2026 Swami Malode. See RARE-UI-LICENSE.
"use client"

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react"

/** Width of one blur layer's slice of the blend margin. */
const BLUR_STEP = 20
const OUTLINE_BLUR_LAYERS = [1, 2, 4, 8, 16].map((blur, index) => ({
  blur,
  style: {
    "--blur": `${blur}px`,
    "--fade-start": `${index * BLUR_STEP}px`,
    "--fade-end": `${(index + 1) * BLUR_STEP}px`,
  } as CSSProperties,
}))

type AddScrollListener = (listener: EventListener, options?: AddEventListenerOptions) => () => void

const addWindowScrollListener: AddScrollListener = (listener, options) => {
  window.addEventListener("scroll", listener, options)
  return () => window.removeEventListener("scroll", listener, options)
}

/** Blend margin the stacked layers taper across, outside the widest label. */
const BLUR_BLEED = BLUR_STEP * OUTLINE_BLUR_LAYERS.length
/** How far the backdrop reaches above and below the outline rows. */
const BLUR_VERTICAL_BLEED = 64

/**
 * Transfer curves for the veil, as 17 stops from 0 to 1 in sRGB.
 *
 * The veil only has to keep the label tones legible, and the labels live at one
 * end of the scale, so a curve that leaves that end alone everywhere except
 * where the backdrop approaches it does most of its work in the brightest (or
 * darkest) fifth of the article — exactly where a plain tint would be most
 * visible. Both curves are the identity over the surface the article already
 * sits on, so the pane is pixel-identical over plain text.
 *
 * dark: identity below 0.18, then a straight roll-off to 0.35 at white, where
 * #595959 keeps 6.4 / 5.6 / 5.0 against ink, muted and advanced.
 * light: identity above 0.75, compressing everything darker into 0.62..0.75;
 * #9e9e9e keeps 6.8 / 5.1 / 5.2 against the same three tones.
 */
const VEIL_CURVES = [
  {
    theme: "light",
    table:
      "0.62 0.631 0.642 0.653 0.663 0.674 0.685 0.696 0.707 0.718 0.728 0.739 0.75 0.8125 0.875 0.938 1",
  },
  {
    theme: "dark",
    table:
      "0 0.0625 0.125 0.182 0.195 0.208 0.22 0.233 0.246 0.259 0.272 0.285 0.298 0.311 0.324 0.337 0.35",
  },
] as const

const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect

export type ProximitySection = {
  id: string
  label: string
  level: number
  /** Heading flagged as advanced material in the article source. */
  advanced?: boolean
  element: HTMLElement
}

export default function ProximitySidebar({
  sections,
  ariaLabel,
  addScrollListener = addWindowScrollListener,
}: {
  sections: ProximitySection[]
  ariaLabel: string
  /** Subscribes to the scroll that moves `sections`; defaults to the window. */
  addScrollListener?: AddScrollListener
}) {
  const [activeId, setActiveId] = useState(sections[0]?.id)
  const [expanded, setExpanded] = useState(false)
  const [metrics, setMetrics] = useState({ content: 0, label: 0 })
  const navRef = useRef<HTMLElement>(null)
  const surfaceRef = useRef<HTMLDivElement>(null)
  const expandedRef = useRef(false)

  useEffect(() => {
    const nav = navRef.current
    const active = nav?.querySelector<HTMLElement>('[aria-current="location"]')
    if (!nav || !active || !activeId) return
    // Scroll the outline so the active dash stays inside its own viewport; a
    // list taller than the reader would otherwise leave it below the fold.
    const navRect = nav.getBoundingClientRect()
    const activeRect = active.getBoundingClientRect()
    const target = nav.scrollTop + activeRect.top - navRect.top - nav.clientHeight * 0.3
    nav.scrollTo({
      top: Math.max(0, target),
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    })
  }, [activeId])

  useEffect(() => {
    let frame = 0
    const update = () => {
      frame = 0
      const active = sections.findLast(({ element }) => element.getBoundingClientRect().top <= 128)
      setActiveId(active?.id ?? sections[0]?.id)
    }
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update)
    }
    update()
    const removeScrollListener = addScrollListener(schedule, { passive: true })
    window.addEventListener("resize", schedule)
    return () => {
      cancelAnimationFrame(frame)
      removeScrollListener()
      window.removeEventListener("resize", schedule)
    }
  }, [sections, addScrollListener])

  // The backdrop is measured from the widest title so it hugs the outline
  // instead of covering the navigation's whole (mostly empty) column, and every
  // title shares that width so their left edges line up.
  useIsoLayoutEffect(() => {
    const surface = surfaceRef.current
    if (!surface) return
    const labels = [...surface.querySelectorAll<HTMLElement>(".reader-outline-label")]
    const range = document.createRange()

    const measure = () => {
      const surfaceRight = surface.getBoundingClientRect().right
      let widest = 0
      let offset = 0
      for (const label of labels) {
        const rect = label.getBoundingClientRect()
        if (rect.width === 0) continue
        // Text width survives truncation; the box width does not.
        range.selectNodeContents(label)
        const textWidth = range.getBoundingClientRect().width
        const style = getComputedStyle(label)
        const padding = Number.parseFloat(style.paddingLeft) + Number.parseFloat(style.paddingRight)
        const maxWidth = Number.parseFloat(style.maxWidth)
        const natural = textWidth + padding
        const width = Number.isFinite(maxWidth) ? Math.min(natural, maxWidth) : natural
        if (width > widest) widest = width
        if (offset === 0) offset = surfaceRight - rect.right
      }
      const label = Math.round(widest)
      const content = Math.round(widest + offset)
      if (label <= 0 || content <= 0) return
      setMetrics((current) =>
        current.label === label && current.content === content ? current : { content, label },
      )
    }

    measure()
    const observer = new ResizeObserver(measure)
    for (const label of labels) observer.observe(label)
    return () => observer.disconnect()
  }, [sections])

  // The rail opens the panel exactly as before; from then on the blurred region
  // keeps it open, so it only collapses once the pointer leaves the backdrop.
  // Pointer tracking, rather than a hover layer, keeps the blurred article text
  // selectable underneath.
  useEffect(() => {
    const nav = navRef.current
    const surface = surfaceRef.current
    if (!nav || !surface) return
    let frame = 0
    let pointer: { x: number; y: number } | null = null

    const update = () => {
      frame = 0
      if (!pointer) return
      const navRect = nav.getBoundingClientRect()
      const surfaceRect = surface.getBoundingClientRect()
      if (surfaceRect.width === 0) return
      const left = Math.max(navRect.left, surfaceRect.right - metrics.content - BLUR_BLEED)
      const top = Math.max(navRect.top, surfaceRect.top - BLUR_VERTICAL_BLEED)
      const bottom = Math.min(navRect.bottom, surfaceRect.bottom + BLUR_VERTICAL_BLEED)
      const inside =
        pointer.x >= left && pointer.x <= navRect.right && pointer.y >= top && pointer.y <= bottom
      if (inside) {
        surface.style.setProperty("--pointer-y", String(pointer.y - surfaceRect.top - 4))
        // The rail opens the panel; the wider blurred region only keeps it open,
        // so sliding left over the article does not dismiss it.
        expandedRef.current = expandedRef.current || nav.matches(":hover")
      } else {
        surface.style.removeProperty("--pointer-y")
        expandedRef.current = false
      }
      setExpanded(expandedRef.current)
    }

    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update)
    }

    const move = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return
      pointer = { x: event.clientX, y: event.clientY }
      schedule()
    }

    const leave = () => {
      pointer = null
      cancelAnimationFrame(frame)
      frame = 0
      surface.style.removeProperty("--pointer-y")
      expandedRef.current = false
      setExpanded(false)
    }

    window.addEventListener("pointermove", move, { passive: true })
    window.addEventListener("blur", leave)
    document.documentElement.addEventListener("pointerleave", leave)
    nav.addEventListener("scroll", schedule, { passive: true })
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener("pointermove", move)
      window.removeEventListener("blur", leave)
      document.documentElement.removeEventListener("pointerleave", leave)
      nav.removeEventListener("scroll", schedule)
    }
  }, [metrics.content])

  return (
    <nav
      ref={navRef}
      data-slot="proximity-sidebar"
      data-expanded={expanded ? "true" : undefined}
      aria-label={ariaLabel}
      className="reader-proximity pointer-events-none absolute inset-y-0 right-0 flex w-96 [scrollbar-width:none] flex-col overflow-y-auto overscroll-contain">
      <svg aria-hidden focusable="false" width="0" height="0" className="absolute">
        <defs>
          {VEIL_CURVES.map(({ theme, table }) => (
            <filter
              key={theme}
              id={`gtmc-outline-veil-${theme}`}
              x="0"
              y="0"
              width="1"
              height="1"
              colorInterpolationFilters="sRGB">
              <feComponentTransfer>
                <feFuncR type="table" tableValues={table} />
                <feFuncG type="table" tableValues={table} />
                <feFuncB type="table" tableValues={table} />
              </feComponentTransfer>
            </filter>
          ))}
        </defs>
      </svg>
      <div
        ref={surfaceRef}
        style={
          {
            "--outline-content-width": metrics.content ? `${metrics.content}px` : undefined,
            "--outline-label-width": metrics.label ? `${metrics.label}px` : undefined,
            "--outline-blur-bleed": `${BLUR_BLEED}px`,
          } as CSSProperties
        }
        className="reader-outline-surface pointer-events-none relative my-auto w-full shrink-0 py-1">
        {OUTLINE_BLUR_LAYERS.map(({ blur, style }) => (
          <span key={blur} aria-hidden className="reader-outline-blur" style={style} />
        ))}
        {/* Above the blur stack, so the grade lands on the blurred result: below
            it, the blur's own kernel would sample ungraded pixels past the
            panel edge and lift the base it is meant to pin. */}
        <span aria-hidden className="reader-outline-pane" />
        {sections.map((section, index) => (
          <a
            key={section.id}
            href={`#${encodeURIComponent(section.id)}`}
            aria-label={section.label}
            aria-current={section.id === activeId ? "location" : undefined}
            data-level={section.level}
            data-advanced={section.advanced ? "true" : undefined}
            style={
              {
                "--row-y": index * 24 + 12,
                "--dash-scale": Math.max(0.25, 1 - section.level * 0.2),
              } as CSSProperties
            }
            className="focus-visible:outline-ring pointer-events-auto relative z-10 ml-auto flex h-6 w-12 items-center justify-end pr-1 after:absolute after:inset-x-0 after:-inset-y-2.5 after:content-[''] focus-visible:outline-2 focus-visible:outline-offset-[-2px]"
            onClick={(event) => {
              event.preventDefault()
              section.element.scrollIntoView({
                behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
                  ? "instant"
                  : "smooth",
                block: "start",
              })
              window.history.replaceState(
                window.history.state,
                "",
                `#${encodeURIComponent(section.id)}`,
              )
              setActiveId(section.id)
              event.currentTarget.blur()
            }}>
            <span
              aria-hidden
              className="reader-outline-label type-ui pointer-events-none absolute right-12 max-w-60 truncate leading-6">
              {section.label}
            </span>
            <span
              aria-hidden
              className="reader-proximity-dash bg-border-strong h-px w-8 origin-right"
            />
          </a>
        ))}
      </div>
    </nav>
  )
}
