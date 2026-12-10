"use client"

import { PenLineIcon, Columns2Icon, EyeIcon, GitPullRequestIcon } from "lucide-react"
import { useTranslations } from "next-intl"

import { IconButton } from "@/components/ui/icon-button"
import { TabsList, TabsTrigger } from "@/components/ui/shadcn/tabs"
import { Tooltip, TooltipTrigger, TooltipContent } from "@/components/ui/shadcn/tooltip"
import { cn } from "@/lib/cn"

export function DraftEditorModeBar({ onOpenChanges }: { onOpenChanges: () => void }) {
  const t = useTranslations("Editor")

  const modes = [
    { value: "write", label: t("writeTab"), icon: PenLineIcon },
    { value: "split", label: t("splitView"), icon: Columns2Icon },
    { value: "preview", label: t("previewTab"), icon: EyeIcon },
  ]

  return (
    <>
      <TabsList aria-label={t("editorModeAria")} className="gap-0">
        {modes.map(({ value, label, icon: Icon }) => (
          <Tooltip key={value}>
            <TooltipTrigger
              render={
                <TabsTrigger
                  value={value}
                  aria-label={label}
                  className={cn(
                    "size-11 border-0 bg-transparent p-0 shadow-none data-selected:bg-tech-main/10 data-selected:text-tech-main-dark data-selected:shadow-[inset_0_-2px_0_var(--color-tech-signal)]",
                    value === "split" && "hidden md:flex",
                  )}
                />
              }>
              <Icon aria-hidden className="size-4" />
            </TooltipTrigger>
            <TooltipContent>{label}</TooltipContent>
          </Tooltip>
        ))}
      </TabsList>
      <IconButton label={t("reviewChanges")} onClick={onOpenChanges}>
        <GitPullRequestIcon aria-hidden />
      </IconButton>
    </>
  )
}
