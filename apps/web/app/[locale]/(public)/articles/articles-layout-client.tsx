"use client"

import { ChevronLeft, ChevronRight, Menu, X } from "lucide-react"
import { useTranslations } from "next-intl"
import * as React from "react"

import { HookSidebar, type HookSidebarItem } from "@/components/articles/hook-sidebar"
import { ArticleOutlineNavigation } from "@/components/articles/outline-navigation"
import { ResizableReader } from "@/components/articles/resizable-reader"
import { IconButton } from "@/components/ui/icon-button"
import { Button } from "@/components/ui/shadcn/button"
import { ScrollArea } from "@/components/ui/shadcn/scroll-area"
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/shadcn/sheet"
import { usePathname } from "@/i18n/navigation"

import { ArticleOutlineProvider, useArticleOutlineEntries } from "./outline/outline-context"
import { useOutline } from "./outline/use-outline"

interface ArticlesLayoutProps {
  children: React.ReactNode
  items: HookSidebarItem[]
}

function SiteNavigation({
  items,
  activeIndex,
  onNavigate,
}: {
  items: HookSidebarItem[]
  activeIndex: number
  onNavigate?: () => void
}) {
  const t = useTranslations("ChapterNav")
  const containerRef = React.useRef<HTMLDivElement>(null)

  React.useEffect(() => {
    if (!items.length || activeIndex < 0) return
    const viewport = containerRef.current?.querySelector<HTMLElement>(
      '[data-slot="scroll-area-viewport"]',
    )
    const active = viewport?.querySelector<HTMLElement>('[data-active="true"]')
    if (!viewport || !active) return
    const bounds = viewport.getBoundingClientRect()
    const row = active.getBoundingClientRect()
    if (row.top >= bounds.top && row.bottom <= bounds.bottom) return
    viewport.scrollTop = Math.max(
      0,
      active.offsetTop - viewport.offsetTop - viewport.clientHeight / 3,
    )
  }, [activeIndex, items.length])

  return (
    <div ref={containerRef} className="flex min-h-0 flex-1 flex-col">
      <ScrollArea className="min-h-0 flex-1">
        {items.length ? (
          <HookSidebar
            items={items}
            value={activeIndex}
            onNavigate={onNavigate}
            aria-label={t("title")}
            className="pr-3 pb-8"
          />
        ) : (
          <p className="text-muted-foreground px-4 py-3 text-sm">{t("empty")}</p>
        )}
      </ScrollArea>
    </div>
  )
}

export function ArticlesLayoutClient({ children, items }: ArticlesLayoutProps) {
  return (
    <ArticleOutlineProvider>
      <ArticlesLayoutShell items={items}>{children}</ArticlesLayoutShell>
    </ArticleOutlineProvider>
  )
}

function ArticlesLayoutShell({ children, items }: ArticlesLayoutProps) {
  const t = useTranslations("ChapterNav")
  const tA11y = useTranslations("CommonA11y")
  const pathname = usePathname()
  const contentRef = React.useRef<HTMLDivElement>(null)
  const outline = useOutline(contentRef, useArticleOutlineEntries())
  const [siteOpen, setSiteOpen] = React.useState(true)
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false)

  React.useEffect(() => {
    const desktop = window.matchMedia("(min-width: 64rem)")
    const closeOnDesktop = (event: MediaQueryListEvent) => {
      if (event.matches) setMobileMenuOpen(false)
    }
    desktop.addEventListener("change", closeOnDesktop)
    return () => desktop.removeEventListener("change", closeOnDesktop)
  }, [])

  const currentPath =
    pathname === "/articles" || pathname === "/articles/" ? "/articles/preface" : pathname
  const activeIndex = items.findIndex(
    (item) =>
      item.href &&
      decodeURIComponent(item.href).endsWith(decodeURIComponent(currentPath).replace(/\/$/, "")),
  )

  return (
    <>
      <div className="fixed bottom-6 left-4 z-30 lg:hidden">
        <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
          <SheetTrigger
            render={
              <Button
                variant="outline"
                size="icon"
                className="bg-card"
                aria-label={tA11y("toggleArticleTree")}
              />
            }>
            <Menu aria-hidden="true" />
          </SheetTrigger>
          <SheetContent side="left" showCloseButton={false} className="w-[min(88vw,24rem)] p-0">
            <SheetHeader className="border-b">
              <div className="flex items-center justify-between gap-3">
                <SheetTitle>{t("title")}</SheetTitle>
                <SheetClose
                  render={
                    <Button variant="ghost" size="icon" aria-label={tA11y("closeNavigationMenu")} />
                  }>
                  <X aria-hidden="true" />
                </SheetClose>
              </div>
            </SheetHeader>
            <SiteNavigation
              items={items}
              activeIndex={activeIndex}
              onNavigate={() => React.startTransition(() => setMobileMenuOpen(false))}
            />
          </SheetContent>
        </Sheet>
      </div>

      <div className="relative mx-auto flex w-full min-w-0 flex-1 gap-4 lg:max-w-7xl">
        <aside
          className={`t-resize relative hidden shrink-0 lg:block ${siteOpen ? "w-64" : "w-8"}`}>
          <div className="reader-rail">
            <div
              id="article-chapters"
              inert={!siteOpen}
              className={`flex w-56 shrink-0 flex-col ${siteOpen ? "" : "invisible"}`}>
              <h2 className="mb-2 flex h-8 items-center pl-4 text-sm font-semibold">
                {t("title")}
              </h2>
              <SiteNavigation items={items} activeIndex={activeIndex} />
            </div>
            <IconButton
              size="icon-sm"
              className="absolute top-0 right-0"
              label={siteOpen ? tA11y("hideChapterNav") : tA11y("showChapterNav")}
              aria-controls="article-chapters"
              aria-expanded={siteOpen}
              onClick={() => setSiteOpen((open) => !open)}>
              <span className="t-icon-swap" data-state={siteOpen ? "a" : "b"}>
                <ChevronLeft className="t-icon" data-icon="a" aria-hidden />
                <ChevronRight className="t-icon" data-icon="b" aria-hidden />
              </span>
            </IconButton>
          </div>
        </aside>
        <div ref={contentRef} data-reader-content className="min-w-0 flex-1">
          <ResizableReader>{children}</ResizableReader>
        </div>
        <aside className="relative z-20 hidden w-10 shrink-0 lg:block">
          <ArticleOutlineNavigation outline={outline} />
        </aside>
      </div>
      <ArticleOutlineNavigation outline={outline} mobile />
    </>
  )
}
