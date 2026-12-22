import { ArrowRight } from "lucide-react"
import type { Metadata } from "next"
import { getTranslations } from "next-intl/server"

import { Button } from "@/components/ui/shadcn/button"
import { Link } from "@/i18n/navigation"

export const metadata: Metadata = {
  robots: { index: false, follow: false },
}

export default async function NotFound() {
  const t = await getTranslations("not-found")
  const title = t("title")
  const description = t("description")
  const returnHome = t("returnHome")
  return (
    <div className="text-muted-foreground selection:bg-foreground/20 selection:text-foreground relative flex min-h-dvh w-full">
      <main className="relative z-10 mx-auto flex w-full max-w-2xl flex-col items-center justify-center px-4 md:px-0">
        <div className="relative mb-8 w-full">
          <div className="border-border-strong bg-overlay/60 relative overflow-hidden border p-8 text-center shadow-sm backdrop-blur-md sm:p-12 md:p-16">
            <div className="t-stagger is-shown status-entrance mb-8 flex flex-col items-center">
              <h1 className="t-stagger-line t-stagger-line--1 display-title text-foreground text-7xl tracking-tight sm:text-8xl md:text-9xl">
                404
              </h1>
              <h2 className="t-stagger-line t-stagger-line--2 display-title text-foreground mt-4 text-xl tracking-tight sm:text-2xl">
                {title}
              </h2>
              <p className="t-stagger-line t-stagger-line--3 text-muted-foreground mx-auto mt-8 mb-10 max-w-md text-center text-base">
                {description}
              </p>
            </div>
            <div className="w-full">
              <Button
                className="flex h-12 items-center justify-center px-8 transition-transform duration-300 hover:scale-105 active:scale-95"
                render={<Link href="/" />}>
                {returnHome}
                <ArrowRight aria-hidden="true" />
              </Button>
            </div>
          </div>
        </div>
      </main>
    </div>
  )
}
