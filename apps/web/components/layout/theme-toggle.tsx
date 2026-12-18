"use client"

import { MonitorIcon, MoonIcon, SunIcon } from "lucide-react"
import { useTranslations } from "next-intl"

import { Button } from "@/components/ui/shadcn/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/shadcn/dropdown-menu"
import { useMounted } from "@/hooks/use-mounted"
import { cn } from "@/lib/cn"
import { useTheme } from "@/lib/theme"

type Mode = "light" | "dark" | "system"

const MODES: readonly Mode[] = ["light", "dark", "system"]

const MENU_LABEL_KEY: Record<Mode, "labelLight" | "labelDark" | "labelSystem"> = {
  light: "labelLight",
  dark: "labelDark",
  system: "labelSystem",
}

function ModeIcon({
  mode,
  className,
  "aria-hidden": ariaHidden,
}: {
  mode: Mode
  className?: string
  "aria-hidden"?: boolean
}) {
  if (mode === "light") return <SunIcon className={className} aria-hidden={ariaHidden} />
  if (mode === "dark") return <MoonIcon className={className} aria-hidden={ariaHidden} />
  return <MonitorIcon className={className} aria-hidden={ariaHidden} />
}

export function ThemeToggle({ className }: { className?: string }) {
  const t = useTranslations("Theme")
  const { theme, setTheme } = useTheme()
  const isMounted = useMounted()

  const effectiveMode: Mode = isMounted ? theme : "system"
  const toggleAriaLabel = t(
    effectiveMode === "light"
      ? "toggleLight"
      : effectiveMode === "dark"
        ? "toggleDark"
        : "toggleSystem",
  )

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={toggleAriaLabel}
            title={toggleAriaLabel}
            className={cn(
              "hover:bg-foreground/10 hover:text-foreground hover:no-underline md:size-10",
              className,
            )}
          />
        }>
        <ModeIcon
          mode={effectiveMode}
          className={cn("size-4", !isMounted && "invisible")}
          aria-hidden
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        sideOffset={8}
        className="border-border bg-overlay/95 w-44 border p-1 shadow-lg backdrop-blur-sm">
        <DropdownMenuRadioGroup
          value={effectiveMode}
          onValueChange={(value) => setTheme(value as Mode)}>
          {MODES.map((option) => (
            <DropdownMenuRadioItem
              key={option}
              value={option}
              className="text-foreground focus:bg-foreground/10 focus:text-foreground cursor-pointer gap-2 rounded-none py-1.5 pr-2 pl-8">
              <ModeIcon mode={option} className="size-3.5 shrink-0" />
              <span className="flex-1">{t(MENU_LABEL_KEY[option])}</span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
