"use client"

import { MenuIcon, XIcon } from "lucide-react"
import { useSession } from "next-auth/react"
import { useTranslations } from "next-intl"
import * as React from "react"

import { LanguageSwitcher } from "@/components/layout/language-switcher"
import { Logo } from "@/components/layout/logo"
import { ThemeToggle } from "@/components/layout/theme-toggle"
import { Button } from "@/components/ui/shadcn/button"
import {
  Sheet,
  SheetTrigger,
  SheetContent,
  SheetClose,
  SheetTitle,
} from "@/components/ui/shadcn/sheet"
import { addSiteScrollListener, getSiteScrollMetrics } from "@/hooks/site-scroll-root"
import { Link, usePathname } from "@/i18n/navigation"

export interface NavLink {
  href: string
  label: string
  requiresAuth?: boolean
}

interface NavProps {
  navLinks: NavLink[]
  includeContributions?: boolean
}

function subscribeHeaderScrolled(onStoreChange: () => void) {
  return addSiteScrollListener(onStoreChange, { passive: true })
}

function getHeaderScrolled() {
  return getSiteScrollMetrics().scrollTop > 8
}

function getServerHeaderScrolled() {
  return false
}

function useHeaderScrolled() {
  return React.useSyncExternalStore(
    subscribeHeaderScrolled,
    getHeaderScrolled,
    getServerHeaderScrolled,
  )
}

const LEAVE_LINGER_MS = 120

const ARTICLE_SECTION = "/articles"
const ARTICLE_ENTRY = "/articles/preface"

function useVisibleNavLinks(navLinks: NavLink[], includeContributions: boolean) {
  const { status } = useSession()

  return React.useMemo(
    () =>
      includeContributions || status === "authenticated"
        ? navLinks
        : navLinks.filter((link) => !link.requiresAuth),
    [includeContributions, navLinks, status],
  )
}

/** Longest href wins so nested routes keep their parent navigation item active. */
function resolveActiveHref(pathname: string, navLinks: NavLink[]) {
  const matches = navLinks.filter((link) => {
    if (pathname === link.href || pathname.startsWith(`${link.href}/`)) return true
    // Article routes link back to the preface, so every article subroute keeps
    // that entry active. Segment boundaries stop `/articles-notes` matching.
    return (
      link.href === ARTICLE_ENTRY &&
      (pathname === ARTICLE_SECTION || pathname.startsWith(`${ARTICLE_SECTION}/`))
    )
  })
  if (matches.length === 0) return null
  return matches.toSorted((a, b) => b.href.length - a.href.length)[0].href
}

export function DesktopNav({ navLinks, includeContributions = false }: NavProps) {
  const pathname = usePathname()
  const links = useVisibleNavLinks(navLinks, includeContributions)
  const listRef = React.useRef<HTMLUListElement>(null)
  const chipRef = React.useRef<HTMLLIElement>(null)
  const [previewKey, setPreviewKey] = React.useState<string | null>(null)
  // Delayed release: on leave, the chip lingers briefly so quick diagonal
  // mouse paths across the bar don't flash it away and back.
  const releaseTimer = React.useRef<number | null>(null)
  const clearRelease = React.useCallback(() => {
    if (releaseTimer.current !== null) {
      window.clearTimeout(releaseTimer.current)
      releaseTimer.current = null
    }
  }, [])
  const previewLink = (href: string) => {
    clearRelease()
    setPreviewKey(href)
  }
  const scheduleRelease = () => {
    clearRelease()
    releaseTimer.current = window.setTimeout(() => {
      releaseTimer.current = null
      setPreviewKey(null)
    }, LEAVE_LINGER_MS)
  }

  const activeHref = React.useMemo(() => resolveActiveHref(pathname, links), [links, pathname])
  const chipKey = previewKey ?? activeHref

  React.useEffect(() => clearRelease, [clearRelease])

  const [resizeTick, setResizeTick] = React.useState(0)
  const lastResizeTick = React.useRef(resizeTick)

  React.useEffect(() => {
    const list = listRef.current
    if (!list || typeof ResizeObserver === "undefined") return
    const ro = new ResizeObserver(() => setResizeTick((tick) => tick + 1))
    ro.observe(list)
    // Late web-font swaps change link metrics without resizing the list box.
    let cancelled = false
    document.fonts?.ready.then(() => {
      if (!cancelled) setResizeTick((tick) => tick + 1)
    })
    return () => {
      cancelled = true
      ro.disconnect()
    }
  }, [])

  React.useLayoutEffect(() => {
    const chipEl = chipRef.current
    const listEl = listRef.current
    if (!chipEl || !listEl) return

    const hide = () => {
      chipEl.style.visibility = "hidden"
    }
    const link = chipKey
      ? listEl.querySelector<HTMLElement>(`[data-nav-key="${CSS.escape(chipKey)}"]`)
      : null
    if (!link) {
      hide()
      return
    }
    // offsetLeft is measured against the positioned <li> wrapper (always 0),
    // so derive the position from viewport rects relative to the list box.
    const listRect = listEl.getBoundingClientRect()
    const linkRect = link.getBoundingClientRect()
    const left = linkRect.left - listRect.left + listEl.scrollLeft
    const width = linkRect.width
    const animate = chipEl.style.visibility === "visible" && lastResizeTick.current === resizeTick
    lastResizeTick.current = resizeTick
    if (!animate) chipEl.style.transition = "none"
    chipEl.style.transform = `translateX(${left}px)`
    chipEl.style.width = `${width}px`
    if (!animate) {
      void chipEl.offsetWidth
      chipEl.style.transition = ""
    }
    chipEl.style.visibility = "visible"
  }, [chipKey, resizeTick])

  const chipIsHome = activeHref !== null && chipKey === activeHref

  return (
    <ul ref={listRef} className="relative hidden items-center gap-1 xl:flex">
      <li
        ref={chipRef}
        aria-hidden="true"
        data-slot="navigation-indicator"
        className={`t-tabs-pill invisible list-none border ${
          chipIsHome
            ? "border-foreground [--tabs-pill-bg:var(--palette-ink)]"
            : "border-border-strong [--tabs-pill-bg:var(--palette-fill)]"
        }`}
      />

      {links.map((link) => {
        const isActive = link.href === activeHref
        const isChipTarget = chipKey === link.href

        return (
          <li key={link.href} className="relative z-10">
            <Link
              href={link.href}
              aria-current={isActive ? "page" : undefined}
              data-nav-key={link.href}
              onMouseEnter={() => previewLink(link.href)}
              onFocus={() => previewLink(link.href)}
              onBlur={() => scheduleRelease()}
              onMouseLeave={() => scheduleRelease()}
              className={`focus-visible:outline-foreground flex h-11 items-center rounded-none border border-transparent px-3 text-sm font-medium whitespace-nowrap transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-[-2px] ${
                isChipTarget && chipIsHome
                  ? "text-info-foreground font-bold"
                  : isChipTarget || isActive
                    ? "text-foreground font-bold"
                    : "text-muted-foreground hover:text-foreground"
              }`}>
              {link.label}
            </Link>
          </li>
        )
      })}
    </ul>
  )
}

export function MobileNav({ navLinks, includeContributions = false }: NavProps) {
  const t = useTranslations("CommonA11y")
  const tFooter = useTranslations("Footer")
  const [isDrawerOpen, setIsDrawerOpen] = React.useState(false)
  const links = useVisibleNavLinks(navLinks, includeContributions)

  return (
    <Sheet open={isDrawerOpen} onOpenChange={setIsDrawerOpen}>
      <SheetTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            className="hover:bg-foreground/10 hover:text-foreground hover:no-underline xl:hidden"
            aria-label={t("toggleNavigationMenu")}
            aria-expanded={isDrawerOpen}
          />
        }>
        <MenuIcon className="size-4" aria-hidden="true" />
      </SheetTrigger>

      <SheetContent
        side="left"
        showCloseButton={false}
        aria-label={t("toggleNavigationMenu")}
        aria-describedby={undefined}
        className="border-border-strong bg-overlay/95 w-[85vw] max-w-xs border-r p-0 backdrop-blur-md xl:hidden">
        <div className="flex h-full flex-col">
          <div className="border-border flex h-16 shrink-0 items-center justify-between border-b px-4">
            <Logo size="md" />
            <SheetTitle className="sr-only">{t("toggleNavigationMenu")}</SheetTitle>
            <SheetClose
              render={
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={t("closeNavigationMenu")}
                  className="hover:bg-foreground/10 hover:text-foreground hover:no-underline"
                />
              }>
              <XIcon className="size-4" aria-hidden="true" />
            </SheetClose>
          </div>
          <nav aria-label={t("toggleNavigationMenu")} className="flex-1 overflow-y-auto p-3">
            <p className="text-muted-foreground mb-2 px-1 font-mono text-xs tracking-[0.2em] uppercase">
              {tFooter("sectionRead")}
            </p>
            <ul className="space-y-1">
              {links.map((link) => (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    onClick={() => setIsDrawerOpen(false)}
                    className="border-border-strong text-foreground hover:border-info hover:bg-foreground/5 flex min-h-11 items-center border-b px-3 text-sm font-medium whitespace-nowrap transition-colors">
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          <div className="border-border flex shrink-0 items-center gap-2 border-t p-3">
            <ThemeToggle />
            <React.Suspense fallback={null}>
              <LanguageSwitcher />
            </React.Suspense>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  )
}

export function SiteHeader({ left, right }: { left: React.ReactNode; right: React.ReactNode }) {
  const scrolled = useHeaderScrolled()

  return (
    <header className="fixed inset-x-0 top-0 z-50">
      <div
        data-scrolled={scrolled ? "" : undefined}
        className="data-scrolled:border-border data-scrolled:bg-overlay/90 border-b border-transparent transition-[background-color,border-color,box-shadow] duration-300 data-scrolled:shadow-[0_8px_24px_-16px_rgb(32_40_60/0.35)] data-scrolled:backdrop-blur-md">
        <div className="site-frame flex h-(--site-header-height) items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-4 xl:gap-6">{left}</div>
          <div className="flex shrink-0 items-center gap-1">{right}</div>
        </div>
      </div>
    </header>
  )
}
