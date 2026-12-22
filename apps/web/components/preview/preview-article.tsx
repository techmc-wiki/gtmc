import { ANSI_COLOR_NAMES, createAnsiColorTagName } from "@gtmc/preprocess/markdown/ansi-colors"
import { buildRehypePlugins, buildRemarkPlugins } from "@gtmc/preprocess/markdown/pipeline/core"
import { rehypeCJKSpacingBrowser } from "@gtmc/preprocess/markdown/transforms/rehype-cjk-spacing.browser"
import { load } from "js-yaml"
import ReactMarkdown from "react-markdown"
import rehypeKatex from "rehype-katex"
import rehypeSanitize, { type Options } from "rehype-sanitize"
import { z } from "zod"

import { H1Component } from "@/components/markdown/heading-components"
import {
  BlockquoteComponent,
  HrComponent,
  OrderedListComponent,
  UnorderedListComponent,
} from "@/components/markdown/misc-components"
import { ParagraphComponent } from "@/components/markdown/paragraph-component"
import { makeSpan } from "@/components/markdown/span-component"
import {
  TableComponent,
  TableDataCell,
  TableHead,
  TableHeaderCell,
} from "@/components/markdown/table-components"
import { createPreviewUrlTransform, type PullRequestPreview } from "@/lib/articles/pr-preview"
import type { MarkdownComponent } from "@/lib/markdown/component-types"

const callouts = {
  warning: ["警告", "Warning"],
  tip: ["提示", "Tip"],
  important: ["重要", "Important"],
  crash: ["崩溃", "Crash"],
  corruption: ["存档损坏", "World corruption"],
}

const colors = Object.fromEntries(
  ANSI_COLOR_NAMES.map((color) => [
    createAnsiColorTagName(color),
    makeSpan({ color: `var(--color-ansi-${color})` }),
  ]),
)

// No generic attributes: not even CSS, arbitrary classes, names or data-* reach React.
const schema: Options = {
  tagNames: [
    "a",
    "aside",
    "b",
    "blockquote",
    "br",
    "code",
    "del",
    "div",
    "em",
    "figure",
    "figcaption",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "hr",
    "i",
    "img",
    "kbd",
    "li",
    "mark",
    "ol",
    "p",
    "pre",
    "s",
    "section",
    "small",
    "span",
    "strong",
    "sub",
    "sup",
    "table",
    "tbody",
    "td",
    "tfoot",
    "th",
    "thead",
    "tr",
    "u",
    "ul",
    "people-mention",
    "mermaid-diagram",
    "litematicaviewer",
    "ponderviewer",
    ...Object.keys(colors),
  ],
  attributes: {
    a: ["href", "id"],
    aside: [["dataCallout", ...Object.keys(callouts)]],
    code: [["className", "language-math", "math-inline", "math-display"]],
    h1: ["id"],
    h2: ["id"],
    h3: ["id"],
    h4: ["id"],
    h5: ["id"],
    h6: ["id"],
    img: ["src", "alt"],
    li: ["id"],
    ol: ["start"],
  },
  clobberPrefix: "preview-",
  protocols: { href: ["https"], src: [] },
  strip: [
    "script",
    "style",
    "iframe",
    "svg",
    "math",
    "object",
    "template",
    "form",
    "video",
    "audio",
  ],
}

const remarkPlugins = buildRemarkPlugins({ includeWikilinks: true })
const rehypePlugins = buildRehypePlugins({
  katex: false,
  cjkSpacingPlugin: rehypeCJKSpacingBrowser,
})
// Sanitize *after* the shared raw HTML parser but before generating trusted math markup.
rehypePlugins.push(
  [rehypeSanitize, schema],
  [rehypeKatex, { trust: false, maxSize: 10, maxExpand: 500 }],
)

function PreviewImage({ src, alt }: { src: string; alt: string }) {
  return (
    <picture>
      <img
        src={src}
        alt={alt}
        loading="lazy"
        referrerPolicy="no-referrer"
        className="mx-auto my-4 h-auto max-w-full"
      />
    </picture>
  )
}

function previewComponents(zh: boolean): Record<string, MarkdownComponent> {
  return {
    ...colors,
    h1: H1Component,
    h2: ({ id, children }) => (
      <h2 id={id} className="type-section mt-10 mb-4 border-b pb-2">
        {children}
      </h2>
    ),
    h3: ({ id, children }) => (
      <h3 id={id} className="type-title border-info mt-7 mb-3 border-l-2 pl-3">
        {children}
      </h3>
    ),
    p: ParagraphComponent,
    ul: UnorderedListComponent,
    ol: OrderedListComponent,
    blockquote: BlockquoteComponent,
    hr: HrComponent,
    table: ({ children }) => <TableComponent>{children}</TableComponent>,
    thead: ({ children }) => <TableHead>{children}</TableHead>,
    th: ({ children }) => <TableHeaderCell>{children}</TableHeaderCell>,
    td: ({ children }) => <TableDataCell>{children}</TableDataCell>,
    aside: ({ "data-callout": type, children }) => (
      <aside className="border-info/40 bg-info/10 my-6 border-l-2 p-4">
        {typeof type === "string" && Object.hasOwn(callouts, type) ? (
          <strong>{callouts[type as keyof typeof callouts][zh ? 0 : 1]}</strong>
        ) : null}
        {children}
      </aside>
    ),
    a: ({ id, href, children }) =>
      href ? (
        <a
          id={id}
          href={href}
          rel="nofollow ugc noreferrer noopener"
          className="focus-ring text-info underline underline-offset-4">
          {children}
        </a>
      ) : (
        <span>{children}</span>
      ),
    img: ({ src, alt }) => (src ? <PreviewImage src={src} alt={alt ?? ""} /> : <span>{alt}</span>),
    pre: ({ children }) => (
      <pre className="bg-accent/25 my-6 overflow-x-auto border p-4">{children}</pre>
    ),
    "people-mention": ({ children }) => <span>@{children}</span>,
    "mermaid-diagram": ({ children }) => (
      <pre className="my-6 overflow-x-auto border p-4">{children}</pre>
    ),
    litematicaviewer: () => <code>::litematica</code>,
    ponderviewer: () => <code>::ponder</code>,
  }
}

const components = { zh: previewComponents(true), en: previewComponents(false) }
const metadata = z.object({
  title: z.string().optional(),
  "intro-title": z.string().optional(),
  "chapter-title": z.string().optional(),
  banner: z.object({ src: z.string(), alt: z.string().optional() }).optional(),
})

function readArticle(text: string) {
  // PR authors must not be able to select a frontmatter engine (e.g. JavaScript).
  const match = /^---\r?\n([\s\S]*?)^---[ \t]*(?:\r?\n|$)/m.exec(text)
  if (!match || match.index !== 0) return { body: text }
  const body = text.slice(match[0].length)
  let data: unknown
  try {
    data = load(match[1], { maxAliases: 0, maxDepth: 10 })
  } catch {
    return { body, invalid: true }
  }
  const result = metadata.safeParse(data)
  if (!result.success) return { body, invalid: true }
  const fields = result.data
  const title = fields.title ?? fields["intro-title"] ?? fields["chapter-title"]
  return {
    body: title ? body.replace(/^\s*#[ \t]+[^\n]*(?:\n|$)/, "") : body,
    title,
    banner: fields.banner,
  }
}

export function PreviewArticle({
  preview,
  article,
  locale,
}: {
  preview: PullRequestPreview
  article: NonNullable<PullRequestPreview["article"]>
  locale: "en" | "zh"
}) {
  const { title, banner, body, invalid } = readArticle(article.text)
  const transform = createPreviewUrlTransform(preview, article.path, locale)
  const src = banner && transform(banner.src, "src")
  return (
    <article
      className="article-prose text-foreground lg:bg-card min-w-0 wrap-anywhere lg:border lg:p-8"
      lang={/\.en\.md$/i.test(article.path) ? "en" : "zh"}>
      {invalid ? (
        <p lang={locale} className="type-ui text-warning mb-4">
          {locale === "zh"
            ? "无法读取文章开头的 YAML 元数据。"
            : "Could not read the article’s YAML frontmatter."}
        </p>
      ) : null}
      {src ? <PreviewImage src={src} alt={banner?.alt ?? ""} /> : null}
      {title ? <H1Component>{title}</H1Component> : null}
      <ReactMarkdown
        remarkPlugins={remarkPlugins}
        rehypePlugins={rehypePlugins}
        components={components[locale]}
        urlTransform={transform}>
        {body}
      </ReactMarkdown>
    </article>
  )
}
