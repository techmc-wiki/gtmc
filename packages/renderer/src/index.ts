import { buildRehypePlugins, buildRemarkPlugins } from "@gtmc/preprocess/markdown/pipeline/core"
import { remarkImageAlt } from "@gtmc/preprocess/markdown/syntax/remark-image-alt"
import { rehypeCJKSpacingBrowser } from "@gtmc/preprocess/markdown/transforms/rehype-cjk-spacing.browser"
import rehypeKatex from "rehype-katex"
import rehypeSanitize from "rehype-sanitize"
import rehypeStringify from "rehype-stringify"
import remarkParse from "remark-parse"
import remarkRehype from "remark-rehype"
import { unified } from "unified"

import { applyFrontmatter, splitFrontmatter } from "./frontmatter"
import { rehypeHighlight } from "./highlight"
import { articleSchema, rehypeReferences } from "./sanitize"

// The publishing pipeline derives missing alt text from nearby Markdown, including
// raw HTML. A blocked image must not echo that markup as visible fallback text.
const previewPlugins = buildRemarkPlugins({ includeWikilinks: true }).filter(
  (plugin) => plugin !== remarkImageAlt,
)

// Raw HTML is parsed into the same tree as GTMC directives. Only trusted renderers
// can add styles, MathML and SVG, after all author-supplied markup is sanitized.
const processor = unified()
  .use(remarkParse)
  .use(previewPlugins)
  .use(remarkRehype, { allowDangerousHtml: true })
  .use(buildRehypePlugins({ katex: false }))
  .use(rehypeSanitize, articleSchema)
  .use(rehypeCJKSpacingBrowser)
  .use(rehypeReferences)
  .use(rehypeHighlight)
  .use(rehypeKatex, { trust: false, maxSize: 20, maxExpand: 1000 })
  .use(rehypeStringify)
  .freeze()

export async function renderArticle(markdown: string): Promise<string> {
  const { body, metadata } = splitFrontmatter(markdown)
  const source = processor.parse(body)
  applyFrontmatter(source, metadata)
  // The directive and mention plugins use offsets into the exact input passed to parse.
  const tree = await processor.run(source, body)
  return `<article class="gtmc-article">${processor.stringify(tree)}</article>`
}
