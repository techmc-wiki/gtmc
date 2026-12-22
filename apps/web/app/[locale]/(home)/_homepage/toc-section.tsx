import { getTranslations } from "next-intl/server"

import { AdvancedMarker } from "@/components/articles/advanced-marker"
import { Link } from "@/i18n/navigation"
import type { ChapterNavNode } from "@/lib/articles/chapter-nav-types"
import { collectAppendixGroups } from "@/lib/articles/navigation-data"
import { articleUrl } from "@/lib/articles/url"

import { ChapterDisclosure } from "./chapter-disclosure"

interface TocSectionProps {
  tree: ChapterNavNode[]
  locale: "en" | "zh"
}

function chapterSections(chapter: ChapterNavNode): ChapterNavNode[] {
  const sections: ChapterNavNode[] = []

  for (const child of chapter.children) {
    if (child.isAppendix) continue
    if (child.isFolder) {
      sections.push(...chapterSections(child))
    } else if (!child.isReadmeIntro) {
      sections.push(child)
    }
  }

  return sections
}

function formatChapterNumber(chapter: ChapterNavNode): string | null {
  const index = chapter.index ?? -1
  if (chapter.isAppendix) {
    return index >= 1 && index <= 26 ? String.fromCharCode(64 + index) : null
  }
  return index >= 1 ? String(index).padStart(2, "0") : null
}

function formatSectionNumber(chapter: ChapterNavNode, sectionIndex: number): string | null {
  const chapterIndex = chapter.index ?? -1
  if (chapterIndex < 1 || sectionIndex < 1) {
    return null
  }
  const chapterPart = chapter.isAppendix ? formatChapterNumber(chapter) : String(chapterIndex)
  if (chapterPart === null) {
    return null
  }
  return `${chapterPart}.${sectionIndex}`
}

const chapterTitleClass =
  "type-title text-foreground decoration-info flex grow items-center self-stretch py-3.5 underline-offset-4 hover:underline"

function ChapterHead({ chapter }: { chapter: ChapterNavNode }) {
  return (
    <>
      <span className="mono-label text-muted-foreground w-8 shrink-0 tabular-nums">
        {formatChapterNumber(chapter) ?? ""}
      </span>
      <Link href={articleUrl(chapter.slug)} className={chapterTitleClass}>
        {chapter.title}
      </Link>
    </>
  )
}

function ChapterBlock({
  chapter,
  sectionCountLabel,
  sectionsLabel,
}: {
  chapter: ChapterNavNode
  sectionCountLabel: string
  sectionsLabel: string
}) {
  const sections = chapterSections(chapter)

  if (sections.length === 0) {
    return (
      <li className="border-border/60 flex items-center gap-3 border-b last:border-b-0">
        <ChapterHead chapter={chapter} />
      </li>
    )
  }

  const panel = (
    <ol className="border-border/60 mt-1 mb-3 ml-11 flex flex-col gap-0.5 border-l pl-3">
      {sections.map((section, index) => (
        <li key={section.id}>
          <Link
            href={articleUrl(section.slug)}
            className="type-ui text-muted-foreground hover:text-foreground flex items-baseline gap-2 py-2 transition-colors">
            <span className="mono-label text-muted-foreground w-8 shrink-0 tabular-nums">
              {formatSectionNumber(chapter, index + 1)}
            </span>
            <span className="min-w-0">
              {section.title}
              {section.isAdvanced && <AdvancedMarker className="ml-1.5" />}
            </span>
          </Link>
        </li>
      ))}
    </ol>
  )

  return (
    <li className="border-border/60 border-b last:border-b-0">
      <ChapterDisclosure
        head={<ChapterHead chapter={chapter} />}
        panel={panel}
        sectionCountLabel={sectionCountLabel}
        sectionsLabel={sectionsLabel}
      />
    </li>
  )
}

export async function TocSection({ tree, locale }: TocSectionProps) {
  const t = await getTranslations({ locale, namespace: "Homepage" })

  const preface = tree.find((node) => node.isPreface && !node.isFolder)
  const chapters = tree.filter((node) => node.isFolder && !node.isAppendix)
  const appendices = collectAppendixGroups(tree).map<ChapterNavNode>(({ owner, nodes }, index) => ({
    id: owner.id,
    title: owner.title,
    slug: owner.slug,
    isFolder: true,
    parentId: null,
    children: owner.isFolder ? nodes : [],
    index: index + 1,
    isAppendix: true,
  }))

  return (
    <section
      id="contents"
      aria-label={t("tocTitle")}
      className="relative z-10 mx-auto w-full max-w-3xl scroll-mt-16 px-4 pt-16 pb-16 sm:px-6 sm:pt-24 sm:pb-24">
      <div className="bg-card border p-4 sm:p-6 lg:p-8">
        <h2 className="type-section text-foreground mb-4">{t("tocTitle")}</h2>

        <ol className="flex flex-col">
          {preface && (
            <li className="border-border/60 flex items-center gap-3 border-b">
              <span className="mono-label text-muted-foreground w-8 shrink-0 tabular-nums">00</span>
              <Link href={articleUrl(preface.slug)} className={chapterTitleClass}>
                {preface.title}
              </Link>
            </li>
          )}

          {chapters.map((chapter) => (
            <ChapterBlock
              key={chapter.id}
              chapter={chapter}
              sectionCountLabel={t("sectionCount", { count: chapterSections(chapter).length })}
              sectionsLabel={t("chapterSections", { title: chapter.title })}
            />
          ))}
        </ol>

        {appendices.length > 0 && (
          <div className="border-border/60 mt-10 border-t pt-6">
            <p className="mono-label text-muted-foreground tracking-wide uppercase">
              {t("appendixHeading")}
            </p>
            <ol className="mt-1 flex flex-col">
              {appendices.map((chapter) => (
                <ChapterBlock
                  key={chapter.id}
                  chapter={chapter}
                  sectionCountLabel={t("sectionCount", { count: chapterSections(chapter).length })}
                  sectionsLabel={t("chapterSections", { title: chapter.title })}
                />
              ))}
            </ol>
          </div>
        )}
      </div>
    </section>
  )
}
