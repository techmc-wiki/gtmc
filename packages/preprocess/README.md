# @gtmc/preprocess

The article build pipeline: source and translation frontmatter, Git attribution
and freshness, manifest generation, Markdown transforms, Shiki highlighting,
article artifacts, the Typst PDF emitter, and banner assets. `generateArticleContent`
owns the site artifacts; `renderMarkdownToHast` and `hastToTypst` turn the same
Markdown into the Typst fragments that `pnpm build:pdf` compiles (see
`tools/pdf/README.md` for the template vocabulary the emitter targets).

Code fences retain their source line breaks and whitespace in the PDF, including
plain-text fences and whitespace-only lines omitted by syntax highlighting.

`generateArticleManifest` and `generateArticleContent` take explicit article,
configuration, data, and asset paths plus the host's logger. The manifest builder
also takes the host's GitHub commit URL resolver. The package has no Next.js,
React, app alias, or working-directory dependency.

The manifest stage also emits `data/people.json`, the resolved people, alias,
maintainer, and attribution-policy data that the app and its client components
read directly instead of parsing configuration YAML at runtime. Content
generation emits the per-locale `data/search/{zh,en}.json` search documents
alongside `data/articles`, so the search route only loads a prebuilt document
list rather than reading article artifacts at request time.

`@gtmc/preprocess/articles/paths` owns the browser-safe file names and URL
prefixes; `articles/layout` adds the Node path helpers used by generators and
scripts. `articles/config` owns the YAML configuration filenames and loaders,
`articles/types` owns the locale tuple and manifest types, and
`articles/content` owns the typed artifact frontmatter.

The web app's `scripts/generate-article-{manifest,content}.ts` supply their paths
and settings, and `scripts/generate-pdf.ts` drives the PDF build.
`pnpm generate:manifest` and `pnpm generate:content` write to
`apps/web/data` and `apps/web/public/article-assets`. Runtime artifact
loading, Next.js caching, React Markdown components, and overall build
orchestration stay in `apps/web`.

`pnpm build:content` starts contributor statistics, the article manifest, and
the glossary concurrently. Article generation starts once the manifest is ready. Contributor
totals persist in `apps/web/.next/cache/repository-contributors/stats.json`.
An unchanged default-branch revision fetches only one commit. On a cache miss,
lightweight requests discover GitHub's opaque pagination cursors without computing
commit diffs, then up to four concurrent requests load activity pages. Every miss
refreshes the complete history and current GitHub author identities; no historical
totals are reused across revisions.

Next.js prerendering uses up to four workers, capped by the host's available CPUs.
Benchmark content with `time pnpm build:content` and prerendering separately with
`time pnpm build:next`; compare cold contributor-cache misses separately from
repeat builds. Logs report each content stage's duration and contributor page count.

Shared contracts and transforms are imported through `@gtmc/preprocess/articles/*` and
`@gtmc/preprocess/markdown/*`. Browser consumers use the browser CJK spacing transform;
Shiki and provenance analysis are server modules. The host passes the persisted
Shiki cache path so content generation and article rendering reuse highlights.

Run `pnpm check` from the workspace root to format-check, lint, and typecheck the
workspace, including this package. The content cache and
PDF workflow hash its sources to invalidate generated output after changes.
