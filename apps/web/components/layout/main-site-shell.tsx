import { getTranslations } from "next-intl/server"
import * as React from "react"

import { AuthAwareDesktopNav, AuthAwareMobileNav } from "@/components/layout/auth-aware-nav"
import { AuthIsland } from "@/components/layout/auth-island"
import { AuthSessionProvider } from "@/components/layout/auth-session-provider"
import { LanguageSwitcher } from "@/components/layout/language-switcher"
import { Logo } from "@/components/layout/logo"
import { SiteHeader } from "@/components/layout/nav"
import { SiteToaster } from "@/components/layout/site-toaster"
import { ThemeToggle } from "@/components/layout/theme-toggle"
import { SearchCommand } from "@/components/search/search-command"

function buildNavLinks(t: Awaited<ReturnType<typeof getTranslations<"Nav">>>) {
  return [
    { href: "/articles/preface", label: t("articles") },
    { href: "/microtiming", label: t("microtiming") },
    { href: "/pdf", label: t("pdf") },
    { href: "/glossary", label: t("glossary") },
    { href: "/properties", label: t("properties") },
    { href: "/about", label: t("about") },
    { href: "/authors", label: t("authors") },
  ]
}

function buildContributorLink(t: Awaited<ReturnType<typeof getTranslations<"Nav">>>) {
  return { href: "/draft", label: t("drafts") }
}

interface MainSiteShellProps {
  children: React.ReactNode
  locale: string
  includeContributorLink?: boolean
}

export async function MainSiteShell({
  children,
  locale,
  includeContributorLink = false,
}: MainSiteShellProps) {
  const [t, tCommonA11y] = await Promise.all([
    getTranslations({ locale, namespace: "Nav" }),
    getTranslations({ locale, namespace: "CommonA11y" }),
  ])
  const baseLinks = buildNavLinks(t)
  const contributorLink = buildContributorLink(t)

  let initialLinks = baseLinks
  if (includeContributorLink) {
    const glossaryIndex = initialLinks.findIndex((link) => link.href === "/glossary")
    initialLinks =
      glossaryIndex === -1
        ? [...initialLinks, contributorLink]
        : [
            ...initialLinks.slice(0, glossaryIndex + 1),
            contributorLink,
            ...initialLinks.slice(glossaryIndex + 1),
          ]
  }

  const leftSlot = (
    <>
      <Logo size="md" className="min-h-11 shrink-0" />
      <React.Suspense fallback={null}>
        <AuthAwareDesktopNav navLinks={initialLinks} contributorLink={contributorLink} />
      </React.Suspense>
    </>
  )

  const rightSlot = (
    <>
      <React.Suspense fallback={null}>
        <SearchCommand />
      </React.Suspense>
      <ThemeToggle className="hidden size-11 md:size-11 xl:flex" />
      <React.Suspense fallback={null}>
        <LanguageSwitcher className="hidden size-11 md:size-11 xl:flex" />
      </React.Suspense>
      <AuthAwareMobileNav navLinks={initialLinks} contributorLink={contributorLink} />
      {/* Controls read as one group; identity terminates the header so the
          account menu anchors to the container edge at every width. */}
      <span aria-hidden="true" className="bg-tech-main/20 mx-1 h-6 w-px shrink-0" />
      <AuthIsland />
    </>
  )

  return (
    <AuthSessionProvider>
      <div className="text-tech-main selection:bg-tech-main/20 selection:text-tech-main-dark relative min-h-screen w-full font-sans">
        <SiteToaster />
        <a
          href="#main-content"
          className="focus:bg-surface-overlay focus:border-tech-main focus:text-tech-main-dark sr-only focus:not-sr-only focus:absolute focus:top-4 focus:left-4 focus:z-[100] focus:border focus:px-4 focus:py-2 focus:font-mono focus:text-xs focus:outline-none">
          {tCommonA11y("skipToMainContent")}
        </a>
        <SiteHeader left={leftSlot} right={rightSlot} />

        <div className="flex min-h-screen w-full flex-col overflow-x-clip">
          <div className="h-16 shrink-0 md:h-20" aria-hidden="true" />

          {/* `--main-fill` is the height left inside `main` once the header spacer and this
              padding are taken; a page that must fit one viewport sizes itself with it.
              Keep it in step with the spacer and padding classes. */}
          <main
            id="main-content"
            className="relative flex w-full flex-1 flex-col p-4 [--main-fill:calc(100dvh-6rem)] sm:p-6 sm:[--main-fill:calc(100dvh-7rem)] md:[--main-fill:calc(100dvh-8rem)] lg:px-12 lg:py-8 lg:[--main-fill:calc(100dvh-9rem)]">
            {children}
          </main>
        </div>
      </div>
    </AuthSessionProvider>
  )
}
