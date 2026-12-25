import { ArrowRight } from "lucide-react"
import { getTranslations } from "next-intl/server"
import type { ComponentProps, ReactNode } from "react"

import { Button } from "@/components/ui/shadcn/button"
import { Input } from "@/components/ui/shadcn/input"
import { Label } from "@/components/ui/shadcn/label"

interface PrLookupProps {
  locale: string
  variant?: ComponentProps<typeof Button>["variant"]
  /** Feedback shown below the field. */
  children?: ReactNode
}

export async function PrLookup({ locale, variant, children }: PrLookupProps) {
  const t = await getTranslations({ locale, namespace: "ArticleAuthoring" })

  return (
    <form action={`/${locale}/preview/pr`} method="get" className="space-y-2">
      <Label htmlFor="pr-number" className="text-foreground">
        {t("numberLabel")}
      </Label>
      <div className="flex flex-col gap-3 sm:flex-row">
        <Input
          id="pr-number"
          name="number"
          autoComplete="off"
          autoCapitalize="off"
          enterKeyHint="go"
          spellCheck={false}
          placeholder="#42"
          required
        />
        <Button type="submit" variant={variant}>
          {t("openPreview")}
          <ArrowRight aria-hidden="true" />
        </Button>
      </div>
      {children}
    </form>
  )
}
