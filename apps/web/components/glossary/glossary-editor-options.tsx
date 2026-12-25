import { getTranslations } from "next-intl/server"
import type { ReactNode } from "react"

import {
  EditorLink,
  ExtensionSearch,
  MarketplaceLink,
} from "@/components/authoring/editor-extension"
import { SectionTitle } from "@/components/ui/headings"
import { Card } from "@/components/ui/shadcn/card"
import { GLOSSARY_FORK_URL, GLOSSARY_GITHUB_DEV_URL } from "@/lib/glossary/source"

/** Third-party CSV editor, not maintained by GTMC. */
const EXTENSION_ID = "vs-office.xlv"

const richTags = {
  code: (chunks: ReactNode) => (
    <code className="bg-accent/25 px-1 font-mono wrap-anywhere">{chunks}</code>
  ),
  strong: (chunks: ReactNode) => <strong className="font-semibold">{chunks}</strong>,
  fork: (chunks: ReactNode) => (
    <a
      href={GLOSSARY_FORK_URL}
      target="_blank"
      rel="noopener noreferrer"
      className="focus-ring text-info underline underline-offset-4">
      {chunks}
    </a>
  ),
}

export async function GlossaryEditorOptions({ locale }: { locale: string }) {
  const t = await getTranslations({ locale, namespace: "Glossary" })

  return (
    <section
      id="spreadsheet"
      className="max-w-3xl scroll-mt-[calc(var(--site-header-height)+1rem)]">
      <SectionTitle>{t("spreadsheetTitle")}</SectionTitle>
      <Card className="space-y-6">
        <div className="space-y-3 leading-relaxed">
          <p>{t("spreadsheetDescription")}</p>
          <p>{t.rich("spreadsheetConsent", richTags)}</p>
        </div>

        <div className="flex flex-wrap gap-3">
          <EditorLink
            href={GLOSSARY_GITHUB_DEV_URL}
            label={t("spreadsheetOpen")}
            variant="outline"
          />
          <MarketplaceLink extensionId={EXTENSION_ID} label={t("spreadsheetMarketplace")} />
        </div>

        <ol className="marker:text-foreground list-decimal space-y-4 pl-6 leading-relaxed">
          <li>{t.rich("spreadsheetStepOpen", richTags)}</li>
          <li>{t.rich("spreadsheetStepBranch", richTags)}</li>
          <li>
            {t("spreadsheetStepFind")}
            <ExtensionSearch
              extensionId={EXTENSION_ID}
              label={t("spreadsheetCopySearch")}
              copiedLabel={t("spreadsheetCopied")}
              failedLabel={t("spreadsheetCopyFailed")}
            />
          </li>
          <li>{t.rich("spreadsheetStepInstall", richTags)}</li>
          <li>{t.rich("spreadsheetStepOpenWith", richTags)}</li>
          <li>{t.rich("spreadsheetStepEdit", richTags)}</li>
          <li>{t.rich("spreadsheetStepDiff", richTags)}</li>
          <li>{t.rich("spreadsheetStepCommit", richTags)}</li>
          <li>{t.rich("spreadsheetStepPullRequest", richTags)}</li>
        </ol>

        <div className="space-y-2 border-t pt-4">
          <h3 className="type-title">{t("spreadsheetLimitsTitle")}</h3>
          <ul className="type-ui text-muted-foreground list-disc space-y-1 pl-6 leading-relaxed">
            <li>{t("spreadsheetLimitChecks")}</li>
            <li>{t("spreadsheetLimitRows")}</li>
            <li>{t("spreadsheetLimitStorage")}</li>
          </ul>
        </div>
      </Card>
    </section>
  )
}
