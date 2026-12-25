import { getTranslations } from "next-intl/server"
import type { ReactNode } from "react"

import {
  EditorLink,
  ExtensionSearch,
  MarketplaceLink,
} from "@/components/authoring/editor-extension"
import { SectionTitle } from "@/components/ui/headings"
import { Card } from "@/components/ui/shadcn/card"
import { githubDevArticleUrl } from "@/lib/articles/source"

const EXTENSION_ID = "techmcwiki.authoring"

function code(chunks: ReactNode) {
  return <code className="bg-accent/25 px-1 font-mono wrap-anywhere">{chunks}</code>
}

export async function LocalArticlePreview({ locale }: { locale: string }) {
  const t = await getTranslations({ locale, namespace: "ArticleAuthoring" })
  const prefaceUrl = githubDevArticleUrl(locale === "zh" ? "Preface.zh.md" : "Preface.en.md")

  return (
    <section
      id="local-preview"
      className="max-w-3xl scroll-mt-[calc(var(--site-header-height)+1rem)]">
      <SectionTitle>{t("localTitle")}</SectionTitle>
      <Card className="space-y-6">
        <p className="leading-relaxed">{t("localDescription")}</p>

        <div className="flex flex-wrap gap-3">
          <EditorLink href={prefaceUrl} label={t("localOpenEditor")} />
          <MarketplaceLink extensionId={EXTENSION_ID} label={t("localMarketplace")} />
        </div>

        <ol className="marker:text-foreground list-decimal space-y-4 pl-6 leading-relaxed">
          <li>
            {t("localStepFind")}
            <ExtensionSearch
              extensionId={EXTENSION_ID}
              label={t("localCopySearch")}
              copiedLabel={t("localCopied")}
              failedLabel={t("localCopyFailed")}
            />
          </li>
          <li>{t.rich("localStepInstall", { code })}</li>
          <li>{t.rich("localStepPreview", { code })}</li>
          <li>{t.rich("localStepCheck", { code })}</li>
        </ol>

        <div className="space-y-2 border-t pt-4">
          <h3 className="type-title">{t("localFallbackTitle")}</h3>
          <p className="type-ui leading-relaxed">{t.rich("localFallback", { code })}</p>
        </div>

        <div className="space-y-2 border-t pt-4">
          <h3 className="type-title">{t("localLimitsTitle")}</h3>
          <ul className="type-ui text-muted-foreground list-disc space-y-1 pl-6 leading-relaxed">
            <li>{t("localLimitMedia")}</li>
            <li>{t("localLimitInteractive")}</li>
            <li>{t("localLimitCommit")}</li>
          </ul>
        </div>
      </Card>
    </section>
  )
}
