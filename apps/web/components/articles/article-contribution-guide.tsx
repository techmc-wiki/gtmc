import {
  ArrowUpRight,
  BookOpen,
  ChevronRight,
  Files,
  GitBranch,
  GitPullRequest,
  Globe,
  Laptop,
  type LucideIcon,
  Plus,
} from "lucide-react"
import { getTranslations } from "next-intl/server"
import { Fragment, type ReactNode, Suspense } from "react"

import { DirectEditCheckbox } from "@/components/articles/direct-edit-checkbox"
import { SectionTitle } from "@/components/ui/headings"
import { Badge } from "@/components/ui/shadcn/badge"
import { Button } from "@/components/ui/shadcn/button"
import { Kbd } from "@/components/ui/shadcn/kbd"
import { Link } from "@/i18n/navigation"
import {
  ARTICLES_GITHUB_DEV_URL,
  ARTICLES_GITHUB_URL,
  ARTICLES_REPOSITORY,
  githubDevArticleUrl,
} from "@/lib/articles/source"

/** Reading order. Each id is a public `#guide-<id>` anchor and the prefix of its title key. */
const STEP_IDS = [
  "open",
  "branch",
  "write",
  "assets",
  "commit",
  "pullRequest",
  "preview",
  "review",
  "revise",
] as const

const VISIBILITY = [
  { id: "browser", icon: Laptop },
  { id: "public", icon: Globe },
  { id: "published", icon: BookOpen },
] as const

const SOURCE_FRONTMATTER = `---
slug: tree-farm-basics
title: 树场基础
index: 1
---`

const TRANSLATION_FRONTMATTER = `---
translates: ./树场基础.zh.md
translated-from-revision: 20ad46927f7ac8db7b9c875504c9a899209214af
title: Tree farm basics
---`

const linkClass = "focus-ring text-info block w-fit underline underline-offset-4"

const jumpLinkClass =
  "focus-ring type-ui text-info flex min-h-11 items-center gap-3 underline-offset-4 hover:underline"

const richTags = {
  code: (chunks: ReactNode) => (
    <code className="mono-label bg-accent/25 px-1 wrap-anywhere">{chunks}</code>
  ),
  kbd: (chunks: ReactNode) => <Kbd>{chunks}</Kbd>,
  strong: (chunks: ReactNode) => <strong className="font-semibold">{chunks}</strong>,
}

type GuideSearchParams = Promise<{ file?: string | string[] }>

interface ArticleContributionGuideProps {
  locale: string
  /** `?file=` points the editor button at the article the reader came from. */
  searchParams: GuideSearchParams
}

export async function ArticleContributionGuide({
  locale,
  searchParams,
}: ArticleContributionGuideProps) {
  const t = await getTranslations({ locale, namespace: "ArticleAuthoring" })
  const metadataGuide =
    locale === "zh" ? "CONTRIBUTING_CN.md#frontmatter-指南" : "CONTRIBUTING.md#frontmatter-guide"
  const githubDocs = `https://docs.github.com/${locale}`
  const editorDocs = `${githubDocs}/codespaces/the-githubdev-web-based-editor`

  return (
    <section id="contribute" className="max-w-3xl scroll-mt-[calc(var(--site-header-height)+1rem)]">
      <SectionTitle>{t("guideTitle")}</SectionTitle>
      <p className="leading-relaxed">{t("guide.intro")}</p>

      <dl className="border-border divide-border my-6 grid divide-y border sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        {VISIBILITY.map(({ id, icon: Icon }) => (
          <div key={id} className="p-4">
            <dt className="type-title text-foreground flex items-center gap-2">
              <Icon aria-hidden="true" className="size-4 shrink-0" />
              {t(`guide.${id}Title`)}
            </dt>
            <dd className="type-ui text-muted-foreground mt-3 leading-relaxed">
              {t(`guide.${id}Body`)}
            </dd>
          </div>
        ))}
      </dl>

      <nav aria-label={t("guideTitle")} className="border-border my-6 border p-4">
        <ol className="grid gap-x-6 sm:grid-cols-2">
          {STEP_IDS.map((id, index) => (
            <li key={id}>
              <a href={`#guide-${id}`} className={jumpLinkClass}>
                <span className="mono-label text-muted-foreground">{index + 1}</span>
                {t(`guide.${id}Title`)}
              </a>
            </li>
          ))}
        </ol>
        <a href="#guide-resume" className={`${jumpLinkClass} border-border mt-2 border-t`}>
          {t("guide.resumeTitle")}
        </a>
      </nav>

      <ol>
        <Step id="open" title={t("guide.openTitle")}>
          <p>{t("guide.openBody")}</p>
          <Suspense
            fallback={<OpenEditor href={ARTICLES_GITHUB_DEV_URL} label={t("openEditor")} />}>
            <TargetEditor locale={locale} searchParams={searchParams} />
          </Suspense>
        </Step>

        <Step id="branch" title={t("guide.branchTitle")}>
          <p>{t.rich("guide.branchBody", richTags)}</p>
          <UiPath
            steps={[{ icon: GitBranch, label: "main" }, { label: "Create new branch" }]}
            description={t("guide.branchPath")}
          />
          <p>{t("guide.forkBody")}</p>
          <ExternalLink href={`${ARTICLES_GITHUB_URL}/fork`}>{t("guide.forkLink")}</ExternalLink>
          <ExternalLink href={`${editorDocs}#create-a-new-branch`}>
            {t("guide.branchScreenshots")}
          </ExternalLink>
        </Step>

        <Step id="write" title={t("guide.writeTitle")}>
          <h4 className="type-title text-foreground pt-1">{t("guide.existingTitle")}</h4>
          <p>{t.rich("guide.existingBody", richTags)}</p>
          <h4 className="type-title text-foreground pt-3">{t("guide.newTitle")}</h4>
          <p>{t.rich("guide.newBody", richTags)}</p>
          <UiPath
            steps={[{ icon: Files, label: "Explorer" }, { label: "New File..." }]}
            description={t("guide.newPath")}
          />
          <p>{t("guide.frontmatterBody")}</p>
          <div className="grid gap-4">
            <Example caption={t("guide.sourceExample")} code={SOURCE_FRONTMATTER} />
            <Example caption={t("guide.translationExample")} code={TRANSLATION_FRONTMATTER} />
          </div>
          <p>{t.rich("guide.frontmatterRules", richTags)}</p>
          <ExternalLink href={`${ARTICLES_GITHUB_URL}/blob/main/${metadataGuide}`}>
            {t("metadataGuide")}
          </ExternalLink>
        </Step>

        <Step id="assets" title={t("guide.assetsTitle")}>
          <p>{t.rich("guide.assetsBody", richTags)}</p>
          <Example
            caption={t("guide.assetsExample")}
            code={`![${t("guide.assetsAlt")}](./img/tree-layout.png)`}
          />
          <p>{t("guide.extensionBody")}</p>
          <a href="#local-preview" className={linkClass}>
            {t("guide.localPreview")}
          </a>
        </Step>

        <Step id="commit" title={t("guide.commitTitle")}>
          <p className="text-foreground">{t("privacy")}</p>
          <ExternalLink
            href={`${githubDocs}/account-and-profile/how-tos/email-preferences/setting-your-commit-email-address`}>
            {t("guide.emailDocs")}
          </ExternalLink>
          <UiPath
            steps={[
              { icon: GitBranch, label: "Source Control" },
              { icon: Plus, label: "Stage Changes" },
              { label: "Message" },
              { label: "Commit & Push" },
            ]}
            description={t("guide.commitPath")}
          />
          <ul className="list-disc space-y-2 pl-5">
            <li>{t.rich("guide.stageBody", richTags)}</li>
            <li>{t.rich("guide.messageBody", richTags)}</li>
            <li>{t.rich("guide.pushBody", richTags)}</li>
          </ul>
          <ExternalLink href={`${editorDocs}#commit-your-changes`}>
            {t("guide.commitScreenshots")}
          </ExternalLink>
        </Step>

        <Step id="pullRequest" title={t("guide.pullRequestTitle")}>
          <p>{t.rich("guide.pullRequestBody", richTags)}</p>
          <UiPath
            steps={[
              { icon: GitPullRequest, label: "Create Pull Request" },
              { label: "Create Draft" },
            ]}
            description={t("guide.pullRequestPath")}
          />
          <dl className="type-ui border-border grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 border p-4">
            <dt className="text-muted-foreground">{t("guide.baseLabel")}</dt>
            <dd className="mono-label wrap-anywhere">{ARTICLES_REPOSITORY}: main</dd>
            <dt className="text-muted-foreground">{t("guide.compareLabel")}</dt>
            <dd className="mono-label wrap-anywhere">{t("guide.compareExample")}</dd>
          </dl>
          <ExternalLink href={`${ARTICLES_GITHUB_URL}/compare`}>
            {t("guide.compareLink")}
          </ExternalLink>
          <ExternalLink href={`${editorDocs}#create-a-pull-request`}>
            {t("guide.pullRequestScreenshots")}
          </ExternalLink>
        </Step>

        <Step id="preview" title={t("guide.previewTitle")}>
          <p>{t.rich("guide.previewBody", richTags)}</p>
          <a href="#pr-number" className={linkClass}>
            {t("guide.previewLink")}
          </a>
        </Step>

        <Step id="review" title={t("guide.reviewTitle")}>
          <ul className="list-disc space-y-2 pl-5">
            <li>{t.rich("guide.draftBody", richTags)}</li>
            <li>{t.rich("guide.readyBody", richTags)}</li>
          </ul>
          <ExternalLink
            href={`${githubDocs}/pull-requests/how-tos/create-pull-requests/changing-the-stage-of-a-pull-request`}>
            {t("guide.reviewScreenshots")}
          </ExternalLink>
        </Step>

        <Step id="revise" title={t("guide.reviseTitle")}>
          <p>{t.rich("guide.reviseBody", richTags)}</p>
          <ExternalLink href={`${editorDocs}#working-with-an-existing-pull-request`}>
            {t("guide.reviseDocs")}
          </ExternalLink>
        </Step>
      </ol>

      <div id="guide-resume" className="border-border border-t py-6">
        <h3 className="type-title text-foreground">{t("guide.resumeTitle")}</h3>
        <ul className="mt-4 list-disc space-y-2 pl-5 leading-relaxed">
          <li>{t.rich("guide.resumeBrowser", richTags)}</li>
          <li>{t.rich("guide.resumeBranch", richTags)}</li>
          <li>
            {t.rich("guide.resumePullRequest", richTags)}
            <ExternalLink href={`${ARTICLES_GITHUB_URL}/pulls?q=is%3Apr+author%3A%40me`}>
              {t("guide.myPullRequests")}
            </ExternalLink>
          </li>
        </ul>
      </div>

      <div className="border-border space-y-3 border-t pt-4">
        <DirectEditCheckbox />
        <Link href="/editorial-policy" className={linkClass}>
          {t("policy")}
        </Link>
      </div>
    </section>
  )
}

async function TargetEditor({
  locale,
  searchParams,
}: {
  locale: string
  searchParams: GuideSearchParams
}) {
  const [{ file }, t] = await Promise.all([
    searchParams,
    getTranslations({ locale, namespace: "ArticleAuthoring" }),
  ])
  const href = typeof file === "string" ? githubDevArticleUrl(file) : ARTICLES_GITHUB_DEV_URL
  // An unusable path resolves to the repository root, so there is no file to name.
  if (href === ARTICLES_GITHUB_DEV_URL) return <OpenEditor href={href} label={t("openEditor")} />

  return (
    <div className="border-info/40 bg-info/10 space-y-3 border p-4">
      <div>
        <p className="type-ui text-foreground">{t("fileLabel")}</p>
        <p className="mono-label text-foreground mt-1 wrap-anywhere">{file}</p>
      </div>
      <OpenEditor href={href} label={t("guide.openTarget")} />
    </div>
  )
}

function OpenEditor({ href, label }: { href: string; label: string }) {
  return (
    <Button render={<a href={href} target="_blank" rel="noopener noreferrer" aria-label={label} />}>
      {label}
      <ArrowUpRight aria-hidden="true" />
    </Button>
  )
}

function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={linkClass}>
      {children}
      <ArrowUpRight aria-hidden="true" className="ml-1 inline size-4" />
    </a>
  )
}

function Step({
  id,
  title,
  children,
}: {
  id: (typeof STEP_IDS)[number]
  title: string
  children: ReactNode
}) {
  return (
    <li
      id={`guide-${id}`}
      className="border-border grid list-none gap-x-4 gap-y-3 border-t py-6 sm:grid-cols-[2.5rem_minmax(0,1fr)]">
      <span aria-hidden="true" className="type-section text-info leading-none">
        {STEP_IDS.indexOf(id) + 1}
      </span>
      <div className="min-w-0 space-y-3 leading-relaxed">
        <h3 className="type-title text-foreground">{title}</h3>
        {children}
      </div>
    </li>
  )
}

/** Controls to select in github.dev, in order. Labels match its default English interface. */
function UiPath({
  steps,
  description,
}: {
  steps: { icon?: LucideIcon; label: string }[]
  description: string
}) {
  return (
    <figure className="border-border bg-card border p-4">
      <div className="flex flex-wrap items-center gap-2" lang="en">
        {steps.map(({ icon: Icon, label }, index) => (
          <Fragment key={label}>
            {index > 0 && (
              <ChevronRight aria-hidden="true" className="text-muted-foreground size-4 shrink-0" />
            )}
            <Badge variant="signal">
              {Icon && <Icon aria-hidden="true" />}
              {label}
            </Badge>
          </Fragment>
        ))}
      </div>
      <figcaption className="type-ui text-muted-foreground mt-3 leading-relaxed">
        {description}
      </figcaption>
    </figure>
  )
}

function Example({ caption, code }: { caption: string; code: string }) {
  return (
    <figure className="min-w-0">
      <figcaption className="type-ui text-muted-foreground mb-2">{caption}</figcaption>
      <pre className="mono-label border-border bg-accent/25 overflow-x-auto border p-4 leading-relaxed">
        <code>{code}</code>
      </pre>
    </figure>
  )
}
