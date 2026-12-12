"use client"

import { LanguagesIcon } from "lucide-react"
import { useLocale, useTranslations } from "next-intl"
import { useCallback } from "react"

import { Button } from "@/components/ui/shadcn/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/shadcn/dropdown-menu"
import { useRouter, usePathname } from "@/i18n/navigation"
import { cn } from "@/lib/cn"

const LOCALES = [
  { value: "en", label: "English" },
  { value: "zh", label: "中文" },
] as const

type Locale = (typeof LOCALES)[number]["value"]

export function LanguageSwitcher({ className = "" }: { className?: string }) {
  const locale = useLocale() as Locale
  const t = useTranslations("CommonA11y")
  const router = useRouter()
  const pathname = usePathname()

  const switchLocale = useCallback(
    (newLocale: Locale) => {
      if (newLocale === locale) return

      router.replace(pathname, { locale: newLocale })
    },
    [locale, pathname, router],
  )

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t("languageSwitcher")}
            title={t("languageSwitcher")}
            className={cn(
              "hover:bg-foreground/10 hover:text-foreground hover:no-underline md:size-10",
              className,
            )}
          />
        }>
        <LanguagesIcon className="size-4" aria-hidden="true" />
      </DropdownMenuTrigger>

      <DropdownMenuContent
        align="end"
        sideOffset={8}
        className="border-border bg-overlay/95 w-40 border p-1 shadow-lg backdrop-blur-sm">
        <DropdownMenuRadioGroup
          value={locale}
          onValueChange={(value) => switchLocale(value as Locale)}>
          {LOCALES.map((item) => (
            <DropdownMenuRadioItem
              key={item.value}
              value={item.value}
              className="text-foreground focus:bg-foreground/10 focus:text-foreground cursor-pointer gap-2 rounded-none">
              <span className="flex-1">{item.label}</span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
