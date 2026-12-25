import { ArrowUpRight, User } from "lucide-react"
import type { Metadata } from "next"
import { getTranslations } from "next-intl/server"
import { Suspense } from "react"

import { SignOutButton } from "@/components/layout/sign-out-button"
import { PageHeader } from "@/components/ui/headings"
import { SegmentedBar } from "@/components/ui/loading-shell-primitives"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/shadcn/avatar"
import { Badge } from "@/components/ui/shadcn/badge"
import { Button } from "@/components/ui/shadcn/button"
import { Card } from "@/components/ui/shadcn/card"
import { guardUser } from "@/lib/auth/guards"

interface ProfilePageProps {
  params: Promise<{ locale: string }>
}

export async function generateMetadata({ params }: ProfilePageProps): Promise<Metadata> {
  const { locale } = await params
  const t = await getTranslations({ locale, namespace: "Profile" })
  return { title: t("pageTitle"), robots: { index: false, follow: false } }
}

export default async function ProfilePage({ params }: ProfilePageProps) {
  const { locale } = await params
  const t = await getTranslations({ locale, namespace: "Profile" })

  return (
    <div className="page-container">
      <PageHeader title={t("pageTitle")} />
      <Suspense fallback={<AccountSummaryFallback label={t("loading")} />}>
        <AccountSummary locale={locale} />
      </Suspense>
    </div>
  )
}

async function AccountSummary({ locale }: { locale: string }) {
  const [{ user }, t] = await Promise.all([
    guardUser(locale, `/${locale}/profile`),
    getTranslations({ locale, namespace: "Profile" }),
  ])
  const { name, githubLogin, email, emailVisibility, image } = user

  return (
    <Card className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-6">
        <Avatar className="border-border-strong bg-accent/25 size-24 border sm:size-32">
          {image && <AvatarImage src={image} alt="" className="object-cover" />}
          <AvatarFallback className="text-muted-foreground">
            <User aria-hidden="true" className="size-10 sm:size-12" />
          </AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1 space-y-4 wrap-anywhere">
          <div className="space-y-1">
            <h2 className="type-section text-foreground">
              <bdi>{name || githubLogin}</bdi>
            </h2>
            {name && githubLogin && <p className="type-ui text-muted-foreground">@{githubLogin}</p>}
          </div>
          {email && (
            <div className="space-y-1">
              <p className="type-ui text-foreground flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="sr-only">{t("emailLabel")}</span>
                <span>{email}</span>
                {emailVisibility === "private" && (
                  <Badge variant="pending">{t("privateBadge")}</Badge>
                )}
              </p>
              {emailVisibility === "private" && (
                <p className="type-ui text-muted-foreground">{t("emailPrivateNotice")}</p>
              )}
            </div>
          )}
        </div>
      </div>
      <div className="border-border flex flex-col gap-4 border-t pt-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6 sm:pt-6">
        <p className="type-ui text-muted-foreground max-w-xl text-pretty">{t("manageHint")}</p>
        <div className="flex shrink-0 items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            className="min-h-11"
            render={
              <a
                href="https://github.com/settings/profile"
                target="_blank"
                rel="noopener noreferrer"
                aria-label={t("manageOnGitHub")}
              />
            }>
            {t("manageOnGitHub")}
            <ArrowUpRight aria-hidden="true" />
          </Button>
          <SignOutButton />
        </div>
      </div>
    </Card>
  )
}

function AccountSummaryFallback({ label }: { label: string }) {
  return (
    <Card aria-busy="true" aria-live="polite" className="space-y-6">
      <span className="sr-only">{label}</span>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-6">
        <SegmentedBar opacity="high" className="size-24 shrink-0 sm:size-32" />
        <div className="min-w-0 flex-1 space-y-4">
          <div className="space-y-2">
            <SegmentedBar opacity="high" className="h-7 w-48 max-w-full md:h-8" />
            <SegmentedBar opacity="low" className="h-5 w-32 max-w-full" />
          </div>
          <SegmentedBar opacity="medium" className="h-5 w-64 max-w-full" />
        </div>
      </div>
      <div className="border-border flex flex-col gap-4 border-t pt-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6 sm:pt-6">
        <SegmentedBar opacity="low" className="h-10 w-full max-w-xl" />
        <div className="flex shrink-0 items-center gap-2">
          <SegmentedBar opacity="medium" className="h-11 w-44" />
          <SegmentedBar opacity="medium" className="size-11" />
        </div>
      </div>
    </Card>
  )
}
