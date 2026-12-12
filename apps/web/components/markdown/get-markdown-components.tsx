import {
  ANSI_COLOR_NAMES,
  createAnsiColorTagName,
  type AnsiColorName,
} from "@gtmc/preprocess/markdown/ansi-colors"
import { useTranslations } from "next-intl"
import type { ReactNode } from "react"

import { LitematicaViewerDynamic } from "@/components/articles/litematica-viewer-dynamic"
import { MicrotimingPonderViewerDynamic } from "@/components/articles/microtiming-ponder-viewer-dynamic"
import { PonderViewerDynamic } from "@/components/articles/ponder-viewer-dynamic"
import { MermaidDiagram } from "@/components/markdown/mermaid-diagram"
import { PeopleMention } from "@/components/markdown/people-mention"
import type { MarkdownComponent, MarkdownComponentProps } from "@/lib/markdown/component-types"
import { MICROTIMING_ASSET_ROUTE, type MicrotimingIndex } from "@/lib/microtiming/microtiming-index"
import { publicationHref } from "@/lib/microtiming/publication-catalog"
import { moduleSceneSource } from "@/lib/ponder/render/loader"
import { normalizeSchematicRepoPath } from "@/lib/schematic/assets"

import { createAComponent } from "./a-component"
import { AdvancedSectionDivComponent } from "./advanced-section"
import { CalloutAside } from "./callout-aside"
import { CodeComponent, PreComponent } from "./code-components"
import { H1Component, H2Component, H3Component } from "./heading-components"
import { IframeComponent } from "./iframe-component"
import { createImageComponent } from "./image-component"
import {
  BlockquoteComponent,
  HrComponent,
  OrderedListComponent,
  SectionComponent,
  SupComponent,
  UnorderedListComponent,
} from "./misc-components"
import { ParagraphComponent } from "./paragraph-component"
import { makeSpan } from "./span-component"
import { TableComponent, TableDataCell, TableHead, TableHeaderCell } from "./table-components"

const LITEMATICA_VIEWER_CONTENT_RE = /(?:<\s*litematicaviewer\b|::litematica(?=$|[\s{]))/i
const PONDER_VIEWER_CONTENT_RE = /(?:<\s*ponderviewer\b|::ponder(?=$|[\s{]))/i

const ansiColorStyles: Record<AnsiColorName, Record<string, string>> = {
  black: { color: "var(--color-ansi-black)" },
  red: { color: "var(--color-ansi-red)" },
  green: { color: "var(--color-ansi-green)" },
  yellow: { color: "var(--color-ansi-yellow)" },
  blue: { color: "var(--color-ansi-blue)" },
  magenta: { color: "var(--color-ansi-magenta)" },
  cyan: { color: "var(--color-ansi-cyan)" },
  white: { color: "var(--color-ansi-white)" },
  "bright-black": { color: "var(--color-ansi-bright-black)" },
  "bright-red": { color: "var(--color-ansi-bright-red)" },
  "bright-green": { color: "var(--color-ansi-bright-green)" },
  "bright-yellow": { color: "var(--color-ansi-bright-yellow)" },
  "bright-blue": { color: "var(--color-ansi-bright-blue)" },
  "bright-magenta": { color: "var(--color-ansi-bright-magenta)" },
  "bright-cyan": { color: "var(--color-ansi-bright-cyan)" },
  "bright-white": { color: "var(--color-ansi-bright-white)" },
}

export function getMarkdownComponents(
  rawPath: string,
  content = "",
  locale?: string,
  headingAction?: ReactNode,
  assetUrls?: Record<string, string>,
  microtimingIndex?: MicrotimingIndex,
): Record<string, MarkdownComponent> {
  const aComponent = createAComponent(rawPath, locale)
  const imageComponent = createImageComponent(rawPath, assetUrls)
  const hasLitematicaViewer = LITEMATICA_VIEWER_CONTENT_RE.test(content)
  const hasPonderViewer = PONDER_VIEWER_CONTENT_RE.test(content)
  const ansiColorComponents = Object.fromEntries(
    ANSI_COLOR_NAMES.map((color) => [
      createAnsiColorTagName(color),
      makeSpan(ansiColorStyles[color]),
    ]),
  ) satisfies Record<string, MarkdownComponent>

  const components = {
    ...ansiColorComponents,
    wtucolor: makeSpan({ color: "red" }),
    ttcolor: makeSpan({ color: "#ff7300" }),
    ctcolor: makeSpan({ color: "#ffae00" }),
    becolor: makeSpan({ color: "green" }),
    eucolor: makeSpan({ color: "blue" }),
    tecolor: makeSpan({ color: "blueviolet" }),
    atcolor: makeSpan({ color: "purple" }),
    nc: ({ node: _node, ...props }: MarkdownComponentProps) => <span {...props} />,
    pp: ({ node: _node, ...props }: MarkdownComponentProps) => <span {...props} />,
    hidden: HiddenComponent,
    table: TableComponent,
    thead: TableHead,
    th: TableHeaderCell,
    td: TableDataCell,
    h1: H1Component,
    h2: H2Component,
    h3: H3Component,
    p: ParagraphComponent,
    a: aComponent,
    ul: UnorderedListComponent,
    ol: OrderedListComponent,
    li: ({ node: _node, ...props }: MarkdownComponentProps) => (
      <li className="text-tech-main-dark relative" {...props} />
    ),
    blockquote: BlockquoteComponent,
    aside: CalloutAside,
    img: imageComponent,
    hr: HrComponent,
    sup: SupComponent,
    section: SectionComponent,
    div: AdvancedSectionDivComponent,
    pre: PreComponent,
    code: CodeComponent,
    "mermaid-diagram": MermaidDiagram,
    "people-mention": PeopleMention,
    iframe: IframeComponent,
  } satisfies Record<string, MarkdownComponent>

  const withH1Action = headingAction
    ? {
        ...components,
        h1: (props: MarkdownComponentProps) => <H1Component {...props} action={headingAction} />,
      }
    : components

  if (!hasLitematicaViewer && !hasPonderViewer) {
    return withH1Action
  }

  return {
    ...withH1Action,
    ...(hasLitematicaViewer && {
      litematicaviewer: ({ node: _node, url, ...rest }: MarkdownComponentProps) => {
        if (typeof url !== "string") return null
        const repoPath = microtimingIndex ? normalizeSchematicRepoPath(url) : null
        const entry = repoPath === null ? undefined : microtimingIndex?.[repoPath]
        if (entry && "manifest" in entry) {
          return (
            <MicrotimingPonderViewerDynamic
              root={MICROTIMING_ASSET_ROUTE}
              manifest={entry.manifest}
              standaloneHref={repoPath === null ? undefined : publicationHref(repoPath)}
            />
          )
        }
        const viewer = <LitematicaViewerDynamic url={url} {...rest} />
        return entry ? (
          <>
            <SimulationFailureNote error={entry.error} />
            {viewer}
          </>
        ) : (
          viewer
        )
      },
    }),
    ...(hasPonderViewer && {
      ponderviewer: ({ src }: MarkdownComponentProps) => (
        <PonderViewerDynamic source={moduleSceneSource(src as string)} />
      ),
    }),
  }
}

function SimulationFailureNote({ error }: { error: string }) {
  const t = useTranslations("LitematicaViewer")
  return (
    <p className="text-tech-main/70 mb-2 text-xs">
      {t("simulationFailed")} <code>{error}</code>
    </p>
  )
}

function HiddenComponent({ className, children, node: _node, ...props }: MarkdownComponentProps) {
  return (
    <span
      className={[
        "guide-line bg-tech-main/8 text-tech-main/80 hover:border-tech-main/35 hover:bg-surface-overlay/85 hover:text-tech-main-dark inline-block rounded-none border px-1.5 py-px filter-[blur(0.18rem)] transition-[filter,text-shadow,color,background-color,border-color] duration-200 [text-shadow:0_0_0.35rem_rgb(var(--color-tech-main)/0.45)] hover:filter-none hover:text-shadow-none",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      {...props}>
      {children}
    </span>
  )
}
