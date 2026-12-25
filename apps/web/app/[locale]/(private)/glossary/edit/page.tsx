import { ArrowLeft } from "lucide-react"
import type { Metadata } from "next"
import { getTranslations } from "next-intl/server"
import { Suspense } from "react"

import { GlossaryEditor } from "@/components/glossary/glossary-editor"
import { GlossaryEditorOptions } from "@/components/glossary/glossary-editor-options"
import { PageHeader } from "@/components/ui/headings"
import { SegmentedBar } from "@/components/ui/loading-shell-primitives"
import { Button } from "@/components/ui/shadcn/button"
import { Link } from "@/i18n/navigation"
import { guardUser } from "@/lib/auth/guards"
import { loadGlossaryManifest } from "@/lib/glossary/manifest"
import { GLOSSARY_EDIT_URL } from "@/lib/glossary/source"

export const metadata: Metadata = {
  robots: { index: false, follow: false },
}

interface EditGlossaryProps {
  params: Promise<{ locale: string }>
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}

export default function EditGlossaryPage({ params, searchParams }: EditGlossaryProps) {
  return (
    <Suspense fallback={<EditGlossaryFallback />}>
      <EditGlossary params={params} searchParams={searchParams} />
    </Suspense>
  )
}

async function EditGlossary({ params, searchParams }: EditGlossaryProps) {
  const [{ locale }, { mode, prefill }] = await Promise.all([params, searchParams])
  const editPath = `/${locale}/glossary/edit`

  if (mode === "spreadsheet") {
    await guardUser(locale, `${editPath}?mode=spreadsheet`)
    const t = await getTranslations({ locale, namespace: "Glossary" })

    return (
      <div className="mx-auto flex max-w-4xl flex-col gap-6 p-4 sm:p-6 md:p-8">
        <PageHeader
          title={t("pageTitle")}
          action={
            <Button variant="ghost" render={<Link href="/glossary/edit" />}>
              <ArrowLeft aria-hidden="true" />
              {t("editorHeading")}
            </Button>
          }
        />
        <GlossaryEditorOptions locale={locale} />
      </div>
    )
  }

  const prefillSlug = typeof prefill === "string" ? prefill : undefined
  const { user } = await guardUser(
    locale,
    prefillSlug ? `${editPath}?prefill=${encodeURIComponent(prefillSlug)}` : editPath,
  )
  const manifest = await loadGlossaryManifest()

  return (
    <GlossaryEditor
      userId={user.id}
      prefillSlug={prefillSlug}
      manifestEntries={manifest.entries}
      locale={locale}
      editUrl={GLOSSARY_EDIT_URL}
    />
  )
}

function EditGlossaryFallback() {
  return (
    <div aria-busy="true" aria-live="polite" className="flex h-[70vh] w-full flex-col gap-3">
      <SegmentedBar opacity="low" className="h-4 w-40" />
      <div className="border-border bg-overlay/30 w-full flex-1 border" />
    </div>
  )
}
