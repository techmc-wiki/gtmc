import { getTranslations, setRequestLocale } from "next-intl/server"
import * as React from "react"

import { AuthIsland } from "@/components/layout/auth-island"
import { AuthSessionProvider } from "@/components/layout/auth-session-provider"
import Footer from "@/components/layout/footer"
import { LanguageSwitcher } from "@/components/layout/language-switcher"
import { Logo } from "@/components/layout/logo"
import { DesktopNav, MobileNav, SiteHeader, type NavLink } from "@/components/layout/nav"
import { SiteToaster } from "@/components/layout/site-toaster"
import { ThemeToggle } from "@/components/layout/theme-toggle"
import { SearchCommand } from "@/components/search/search-command"

interface MainSiteShellProps {
  children: React.ReactNode
  locale: string
  includeContributorLink?: boolean
  layout?: "standard" | "full-bleed" | "workspace"
}

export async function MainSiteShell({
  children,
  locale,
  includeContributorLink = false,
  layout = "standard",
}: MainSiteShellProps) {
  setRequestLocale(locale)
  const [t, tCommonA11y] = await Promise.all([
    getTranslations({ locale, namespace: "Nav" }),
    getTranslations({ locale, namespace: "CommonA11y" }),
  ])
  const navLinks = [
    { href: "/articles/preface", label: t("articles") },
    { href: "/microtiming", label: t("microtiming") },
    { href: "/pdf", label: t("pdf") },
    { href: "/glossary", label: t("glossary") },
    { href: "/contributions", label: t("contributions"), requiresAuth: true },
    { href: "/properties", label: t("properties") },
    { href: "/about", label: t("about") },
    { href: "/authors", label: t("authors") },
  ] satisfies NavLink[]

  const leftSlot = (
    <>
      <Logo size="md" className="min-h-11 shrink-0" />
      <React.Suspense fallback={null}>
        <DesktopNav navLinks={navLinks} includeContributions={includeContributorLink} />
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
      <MobileNav navLinks={navLinks} includeContributions={includeContributorLink} />
      {/* Controls read as one group; identity terminates the header so the
          account menu anchors to the container edge at every width. */}
      <span aria-hidden="true" className="bg-foreground/20 mx-1 h-6 w-px shrink-0" />
      <AuthIsland />
    </>
  )

  return (
    <AuthSessionProvider>
      <div className="text-muted-foreground selection:bg-foreground/20 selection:text-foreground relative pt-(--site-header-height) font-sans">
        <SiteToaster />
        <a
          href="#main-content"
          className="focus:bg-overlay focus:border-border-strong focus:text-foreground sr-only focus:not-sr-only focus:absolute focus:top-4 focus:left-4 focus:z-[100] focus:border focus:px-4 focus:py-2 focus:font-mono focus:text-xs focus:outline-none">
          {tCommonA11y("skipToMainContent")}
        </a>
        <SiteHeader left={leftSlot} right={rightSlot} />
        <main id="main-content" className="site-main" data-layout={layout}>
          {children}
        </main>
      </div>
      {layout !== "workspace" && <Footer />}
    </AuthSessionProvider>
  )
}
