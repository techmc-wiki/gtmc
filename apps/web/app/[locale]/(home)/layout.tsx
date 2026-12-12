import type { ReactNode } from "react"

import { MainSiteShell } from "@/components/layout/main-site-shell"

export default async function HomeLayout({
  children,
  params,
}: {
  children: ReactNode
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  return (
    <MainSiteShell locale={locale} layout="full-bleed">
      {children}
    </MainSiteShell>
  )
}
