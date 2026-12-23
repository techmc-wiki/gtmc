import { BlobError } from "@vercel/blob"
import { ArrowRight, ArrowUpRight } from "lucide-react"
import { useFormatter, useTranslations } from "next-intl"
import { getTranslations } from "next-intl/server"

import { SectionTitle } from "@/components/ui/headings"
import { Button } from "@/components/ui/shadcn/button"
import { Link } from "@/i18n/navigation"
import { type DraftSummary, listDrafts } from "@/lib/drafts/store"

import { DeletePrivateCopy } from "./delete-private-copy"

export async function SavedWork({ authorId }: { authorId: string }) {
  const drafts = await listDrafts(authorId).catch((error: unknown) => {
    if (!(error instanceof BlobError)) throw error
    return null
  })
  if (drafts?.length === 0) return null

  const t = await getTranslations("Drafts")
  return (
    <section id="saved-work" className="scroll-mt-4">
      <SectionTitle className="mb-0">{t("savedWork")}</SectionTitle>
      {drafts ? (
        <ul className="divide-border divide-y">
          {drafts.map((draft) => (
            <SavedWorkRow key={draft.id} draft={draft} />
          ))}
        </ul>
      ) : (
        <p className="type-ui text-destructive py-3" role="alert">
          {t("savedWorkFailed")}
        </p>
      )}
    </section>
  )
}

function SavedWorkRow({ draft }: { draft: DraftSummary }) {
  const t = useTranslations("Drafts")
  const format = useFormatter()
  const { kind, id, etag, count, githubPrUrl, updatedAt } = draft
  const article = kind === "article"
  const title = draft.title || (article ? t("untitledArticle") : t("untitledGlossary"))
  const date = format.dateTime(new Date(updatedAt), { dateStyle: "medium" })

  return (
    <li className="flex flex-col gap-3 py-3 md:flex-row md:items-center md:justify-between">
      <div className="min-w-0 space-y-1">
        <h3 className="type-body text-foreground font-medium wrap-anywhere">
          <bdi>{title}</bdi>
        </h3>
        <p className="type-ui text-muted-foreground flex flex-wrap gap-x-4 gap-y-1">
          <span>{article ? t("filesCount", { count }) : t("changesCount", { count })}</span>
          <time dateTime={updatedAt}>{t("updatedAt", { date })}</time>
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2 md:shrink-0">
        {githubPrUrl && (
          <a
            href={githubPrUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="focus-ring type-ui text-foreground hover:text-info inline-flex min-h-11 items-center gap-2 underline underline-offset-4 md:me-2">
            {t("openPullRequest")} <span className="sr-only">{title}</span>
            <ArrowUpRight className="size-4" aria-hidden="true" />
          </a>
        )}
        <Button
          size="sm"
          variant="outline"
          className="min-h-11"
          render={<Link href={article ? `/draft/${id}` : `/glossary/edit/${id}`} />}>
          {article ? t("exportArticle") : t("continueDraft")}{" "}
          <span className="sr-only">{title}</span>
          <ArrowRight aria-hidden="true" />
        </Button>
        <DeletePrivateCopy kind={kind} id={id} title={title} etag={etag} />
      </div>
    </li>
  )
}
