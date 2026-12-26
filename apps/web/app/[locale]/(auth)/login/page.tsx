"use client"

import { ArrowLeft, LoaderCircle, Lock } from "lucide-react"
import { signIn } from "next-auth/react"
import { useTranslations } from "next-intl"
import { useState } from "react"

import { GithubIcon } from "@/components/ui/icons"
import { Button } from "@/components/ui/shadcn/button"
import { Link } from "@/i18n/navigation"

function sanitizeCallbackUrl(raw: string | null): string {
  if (!raw) return "/contributions"
  try {
    const parsed = new URL(raw, window.location.origin)
    if (parsed.origin === window.location.origin) {
      return parsed.pathname + parsed.search + parsed.hash
    }
  } catch {}
  return "/contributions"
}

export default function LoginPage() {
  const [isLoading, setIsLoading] = useState(false)
  const t = useTranslations("Auth")

  const handleLogin = async () => {
    setIsLoading(true)
    const callbackUrl = sanitizeCallbackUrl(
      new URLSearchParams(window.location.search).get("callbackUrl"),
    )
    await signIn("github", { callbackUrl })
  }

  return (
    <div className="text-muted-foreground selection:bg-foreground/20 selection:text-foreground relative flex min-h-dvh w-full overflow-hidden font-sans">
      <main className="relative z-10 mx-auto flex w-full max-w-lg flex-col items-center justify-center px-4 md:px-0">
        <div className="group relative mb-8 w-full">
          <div className="border-border-strong bg-overlay/60 t-stagger is-shown relative overflow-hidden border p-6 text-center shadow-sm backdrop-blur-md md:p-10">
            <div className="mb-8 flex flex-col items-center">
              <div className="border-border-strong bg-foreground/5 mb-4 flex size-12 items-center justify-center border">
                <Lock aria-hidden="true" className="text-foreground size-6" />
              </div>
              <h1 className="display-title text-foreground t-stagger-line relative text-3xl tracking-tight">
                {t("heading")}
              </h1>
            </div>

            <p className="text-foreground/70 t-stagger-line t-stagger-line--2 mx-auto mb-8 max-w-xs text-sm">
              {t("description")}
            </p>

            <div className="w-full">
              <Button
                onClick={handleLogin}
                disabled={isLoading}
                className="flex h-12 w-full items-center justify-center transition-transform duration-300 hover:scale-[1.02] active:scale-[0.98]">
                {isLoading ? (
                  <span className="flex items-center">
                    <LoaderCircle
                      aria-hidden="true"
                      className="mr-2 size-4 animate-spin motion-reduce:animate-none"
                    />
                    {t("connectingLabel")}
                  </span>
                ) : (
                  <>
                    <GithubIcon className="size-4" />
                    {t("loginCta")}
                  </>
                )}
              </Button>
            </div>

            <div className="mt-6 text-xs opacity-60">
              <Link
                href="/"
                className="hover:text-foreground mt-2 inline-flex items-center gap-1.5 underline decoration-dashed underline-offset-4 transition-colors">
                <ArrowLeft aria-hidden="true" className="size-3.5" />
                {t("returnLink")}
              </Link>
            </div>
          </div>
        </div>
      </main>
    </div>
  )
}
