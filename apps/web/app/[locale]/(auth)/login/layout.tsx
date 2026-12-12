import type { Metadata } from "next"
import { setRequestLocale } from "next-intl/server"
import type { ReactNode } from "react"

import Footer from "@/components/layout/footer"

export const metadata: Metadata = {
  title: "Login",
  description: "Authenticate to access GTMC Wiki.",
  robots: { index: false, follow: false },
}

export default async function LoginLayout({
  children,
  params,
}: {
  children: ReactNode
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  setRequestLocale(locale)

  return (
    <>
      {children}
      <Footer />
    </>
  )
}
