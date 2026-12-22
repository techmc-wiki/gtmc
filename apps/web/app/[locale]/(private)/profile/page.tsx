import { BlobError } from "@vercel/blob"
import { User } from "lucide-react"
import type { Metadata } from "next"
import type { Session } from "next-auth"
import { getTranslations } from "next-intl/server"
import { Suspense, type ReactNode } from "react"

import { updateProfileAction } from "@/actions/profile"
import { SignOutButton } from "@/components/layout/sign-out-button"
import { SegmentedBar } from "@/components/ui/loading-shell-primitives"
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/shadcn/avatar"
import { Badge } from "@/components/ui/shadcn/badge"
import { Button } from "@/components/ui/shadcn/button"
import { Input } from "@/components/ui/shadcn/input"
import { Label } from "@/components/ui/shadcn/label"
import { guardUser } from "@/lib/auth/guards"
import { readProfile } from "@/lib/auth/profile"
import { cn } from "@/lib/cn"

import { SavedWork } from "./saved-work"

export const metadata: Metadata = {
  title: "User Profile",
  description: "Your GTMC account settings and profile management.",
  robots: { index: false, follow: false },
}

export default async function ProfilePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params
  const t = await getTranslations({ locale, namespace: "Profile" })

  return (
    <div className="page-container mt-4 sm:mt-8">
      <div className="border-border-strong border-b-2 pb-4">
        <h1 className="display-title text-foreground text-3xl md:text-5xl">{t("pageTitle")}</h1>
      </div>

      <Suspense fallback={<ProfileFormFallback />}>
        <ProfileContent locale={locale} />
      </Suspense>
    </div>
  )
}

async function ProfileContent({ locale }: { locale: string }) {
  const { user } = await guardUser(locale, `/${locale}/profile`)
  if (!process.env.DRAFT_BLOB_STORE_ID) return <AccountSummary user={user} />

  return (
    <>
      <ProfileForm account={user} locale={locale} />
      <Suspense fallback={null}>
        <SavedWork authorId={user.id} />
      </Suspense>
    </>
  )
}

function ProfileAvatar({ user }: { user: Session["user"] }) {
  return (
    <Avatar className="border-border-strong bg-foreground/10 ring-foreground/20 relative box-border flex aspect-square size-24 items-center justify-center overflow-hidden rounded-none border-2 p-1 ring-1 sm:size-32 md:size-40">
      {user.image && (
        <AvatarImage
          src={user.image}
          alt={user.name || user.githubLogin || ""}
          className="object-cover"
        />
      )}
      <AvatarFallback className="text-muted-foreground bg-transparent">
        <User aria-hidden="true" className="size-10 sm:size-12 md:size-14" />
      </AvatarFallback>
    </Avatar>
  )
}

function AccountSummary({ user }: { user: Session["user"] }) {
  return (
    <div className="border-border-strong bg-overlay/60 flex flex-wrap items-center gap-4 border p-4 sm:gap-6 sm:p-6">
      <ProfileAvatar user={user} />
      <div className="min-w-0 flex-1 space-y-1 wrap-anywhere">
        <p className="type-title">{user.name || user.githubLogin}</p>
        {user.email && <p className="type-ui text-muted-foreground">{user.email}</p>}
      </div>
      <SignOutButton />
    </div>
  )
}

async function ProfileForm({ account, locale }: { account: Session["user"]; locale: string }) {
  const profile = await readProfile(account.id).catch((error: unknown) => {
    if (!(error instanceof BlobError)) throw error
    return undefined
  })
  if (profile === undefined) return <AccountSummary user={account} />
  const user = { ...account, ...profile }
  const t = await getTranslations({ locale, namespace: "Profile" })
  const emailVisibility = user.emailVisibility

  const emailLabel = (
    <EmailLabel
      label={t("emailLabel")}
      readOnlyBadge={t("readOnlyBadge")}
      privateBadge={t("privateBadge")}
      isPrivate={emailVisibility === "private"}
    />
  )

  return (
    <div className="border-border-strong bg-overlay/60 w-full border">
      <form
        action={updateProfileAction as unknown as (formData: FormData) => void}
        className="space-y-8 p-4 sm:p-6 md:p-8 lg:p-12">
        <div className="flex flex-col items-start gap-4 sm:gap-6 md:gap-8">
          <ProfileAvatar user={user} />

          <FormField htmlFor="profile-image" label={t("avatarUrlLabel")} className="w-full flex-1">
            <Input
              id="profile-image"
              name="image"
              type="url"
              autoComplete="url"
              aria-describedby="profile-image-hint"
              defaultValue={user.image || ""}
              placeholder="https://..."
            />
            <p id="profile-image-hint" className="text-muted-foreground text-xs">
              {t("avatarUrlHint")}
            </p>
          </FormField>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:gap-6 md:gap-8">
          <FormField htmlFor="profile-name" label={t("usernameLabel")}>
            <Input
              id="profile-name"
              name="name"
              autoComplete="name"
              defaultValue={user.name || ""}
              required
            />
          </FormField>
          <FormField htmlFor="profile-email" label={emailLabel}>
            <Input id="profile-email" type="email" defaultValue={user.email || ""} disabled />
            {emailVisibility === "private" && (
              <p className="text-muted-foreground text-xs">{t("emailPrivateNotice")}</p>
            )}
          </FormField>
        </div>

        <div className="flex items-center justify-between gap-4">
          <SignOutButton />
          <Button type="submit">{t("saveButton")}</Button>
        </div>
      </form>
    </div>
  )
}

function ProfileFormFallback() {
  return (
    <div
      aria-busy="true"
      aria-live="polite"
      className="border-border-strong bg-overlay/60 w-full border">
      <div className="space-y-8 p-4 sm:p-6 md:p-8 lg:p-12">
        <div className="flex flex-col items-start gap-4 sm:gap-6 md:gap-8">
          <SegmentedBar opacity="high" className="size-24 sm:size-32 md:size-40" />
          <div className="w-full flex-1 space-y-3">
            <SegmentedBar opacity="low" className="h-3 w-24" />
            <SegmentedBar opacity="medium" showBorder className="h-11 w-full" />
          </div>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:gap-6 md:gap-8">
          {[0, 1].map((field) => (
            <div key={field} className="space-y-3">
              <SegmentedBar opacity="low" className="h-3 w-20" />
              <SegmentedBar opacity="medium" showBorder className="h-11 w-full" />
            </div>
          ))}
        </div>
        <div className="flex items-center justify-between gap-4">
          <SegmentedBar opacity="low" className="h-10 w-24" />
          <SegmentedBar opacity="high" className="h-10 w-24" />
        </div>
      </div>
    </div>
  )
}

function EmailLabel({
  label,
  readOnlyBadge,
  privateBadge,
  isPrivate,
}: {
  label: string
  readOnlyBadge: string
  privateBadge: string
  isPrivate: boolean
}) {
  return (
    <span className="flex items-center gap-2">
      {label}
      <Badge variant="neutral">{readOnlyBadge}</Badge>
      {isPrivate && <Badge variant="pending">{privateBadge}</Badge>}
    </span>
  )
}

interface FormFieldProps {
  label: ReactNode
  htmlFor?: string
  children: ReactNode
  className?: string
}

function FormField({ label, htmlFor, children, className }: FormFieldProps) {
  return (
    <div className={cn(`space-y-3 sm:space-y-4`, className)}>
      <Label htmlFor={htmlFor} className="block">
        {label}
      </Label>
      {children}
    </div>
  )
}
