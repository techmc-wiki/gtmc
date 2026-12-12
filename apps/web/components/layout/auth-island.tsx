"use client"

import { LogOut, User } from "lucide-react"
import { useSession, signOut } from "next-auth/react"
import { useTranslations } from "next-intl"

import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/shadcn/avatar"
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
} from "@/components/ui/shadcn/dropdown-menu"
import { Link } from "@/i18n/navigation"

function AuthIslandContent() {
  const { data: session, status } = useSession()
  const t = useTranslations("IconActions")

  // Size the skeleton to the resolved avatar footprint to avoid header shift.
  if (status === "loading") {
    return (
      <div className="flex size-11 items-center justify-center">
        <div className="border-border bg-foreground/5 size-8 animate-pulse border" />
      </div>
    )
  }

  if (status === "unauthenticated" || !session?.user) {
    return (
      <Link
        href="/login"
        aria-label={t("login")}
        title={t("login")}
        className="group hover:bg-foreground/10 focus-visible:outline-foreground flex size-11 items-center justify-center transition-colors focus-visible:outline-2 focus-visible:outline-offset-2">
        <Avatar className="border-border bg-foreground/10 group-hover:border-border-strong relative size-8 items-center justify-center overflow-hidden border transition-colors">
          <User
            aria-hidden="true"
            className="text-muted-foreground group-hover:text-foreground size-4 transition-colors"
          />
        </Avatar>
      </Link>
    )
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <button
            type="button"
            aria-label={session.user.name ?? undefined}
            className="hover:bg-foreground/10 focus-visible:outline-foreground flex size-11 items-center justify-center focus-visible:outline-2 focus-visible:outline-offset-2"
          />
        }>
        <Avatar className="border-border bg-foreground/10 relative size-8 overflow-hidden border">
          {session.user.image ? (
            <AvatarImage
              src={session.user.image}
              alt={session.user.name || "Avatar"}
              loading="lazy"
              className="object-cover"
            />
          ) : (
            <AvatarFallback className="text-muted-foreground bg-transparent font-mono text-xs font-bold uppercase">
              {(session.user.name || "?")[0]}
            </AvatarFallback>
          )}
        </Avatar>
      </DropdownMenuTrigger>

      <DropdownMenuContent
        align="end"
        sideOffset={8}
        className="border-border bg-overlay/95 w-48 border p-2 shadow-lg backdrop-blur-sm">
        <div className="guide-line mb-2 border-b pb-2">
          <p className="text-foreground truncate font-mono text-xs font-bold">
            {session.user.name}
          </p>
          <p className="text-muted-foreground truncate font-mono text-xs">{session.user.email}</p>
        </div>
        <DropdownMenuGroup className="flex flex-col gap-1">
          <DropdownMenuItem
            className="text-foreground hover:bg-foreground/10 focus:bg-foreground/10 focus:text-foreground cursor-pointer rounded-none px-2 py-1.5 font-mono text-xs transition-colors"
            render={<Link href="/profile" />}>
            <User aria-hidden="true" className="size-3.5" />
            <span>{t("profile")}</span>
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() => signOut({ callbackUrl: "/" })}
            className="text-foreground hover:bg-foreground/10 focus:bg-foreground/10 focus:text-foreground cursor-pointer rounded-none px-2 py-1.5 font-mono text-xs transition-colors">
            <LogOut aria-hidden="true" className="size-3.5" />
            <span>{t("signOut")}</span>
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function AuthIsland() {
  return (
    <div className="relative size-11 shrink-0">
      <AuthIslandContent />
    </div>
  )
}
