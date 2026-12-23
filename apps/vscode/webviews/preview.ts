// oxlint-disable-next-line import/no-unassigned-import -- Load translations before other modules.
import "./l10n"
import { renderArticle } from "@gtmc/renderer"
import * as l10n from "@vscode/l10n"
import { initialize as initializeMermaid, render as renderDiagram } from "mermaid"

import type { Asset, PreviewRequest, PreviewResponse } from "../src/preview/messages"

// oxlint-disable-next-line import/no-unassigned-import -- Load article styles before webview overrides.
import "@gtmc/renderer/style.css"
// oxlint-disable-next-line import/no-unassigned-import -- Bundle the preview stylesheet.
import "./preview.css"

declare function acquireVsCodeApi(): { postMessage(message: PreviewRequest): void }

const vscode = acquireVsCodeApi()
const sendToHost = vscode.postMessage.bind(vscode)
const root = document.querySelector("main")!
const dark = document.body.matches(".vscode-dark, .vscode-high-contrast")
let version = -1
let targets: (HTMLImageElement | HTMLButtonElement)[] = []
let diagrams = new Map<string, string>()

initializeMermaid({
  startOnLoad: false,
  securityLevel: "strict",
  suppressErrorRendering: true,
  theme: dark ? "dark" : "default",
})

async function renderDiagrams(revision: number): Promise<void> {
  const rendered = new Map<string, string>()
  let index = 0
  for (const node of root.querySelectorAll("mermaid-diagram")) {
    const source = node.textContent ?? ""
    try {
      let url = rendered.get(source) ?? diagrams.get(source)
      if (!url) {
        const { svg } = await renderDiagram(`gtmc-${revision}-${index++}`, source)
        if (revision !== version) return
        // Keep SVG links, styles and event handlers isolated from the webview document.
        url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
      }
      rendered.set(source, url)
      const image = document.createElement("img")
      image.className = dark ? "diagram dark" : "diagram"
      image.alt = l10n.t("Mermaid diagram")
      image.src = url
      node.replaceChildren(image)
    } catch (error) {
      if (revision !== version) return
      const diagnostic = document.createElement("pre")
      diagnostic.className = "preview-error"
      diagnostic.textContent = `Mermaid: ${String(error)}\n\n${source}`
      node.replaceChildren(diagnostic)
    }
  }
  diagrams = rendered
}

function prepareAssets(article: DocumentFragment): Asset[] {
  const assets: Asset[] = []
  targets = []
  for (const image of article.querySelectorAll<HTMLImageElement>("img[src]")) {
    assets.push({ kind: "image", path: image.getAttribute("src")! })
    image.removeAttribute("src")
    targets.push(image)
  }
  for (const element of article.querySelectorAll("a[href], litematicaviewer[url]")) {
    const embed = element.localName === "litematicaviewer"
    const path = element.getAttribute(embed ? "url" : "href")!
    if (!embed && path.startsWith("#")) continue
    // Keep fragment navigation, but never navigate the webview to an external URL.
    element.removeAttribute("href")
    if (!/\.litematic(?:[?#]|$)/i.test(path)) continue

    const button = document.createElement("button")
    button.type = "button"
    button.className = embed ? "schematic-embed" : "schematic-link"
    button.disabled = true
    button.title = l10n.t("Only local schematics inside this workspace can be opened.")
    if (embed) {
      button.textContent = l10n.t("Open schematic: {0}", element.textContent)
    } else {
      while (element.firstChild) button.append(element.firstChild)
      if (!button.hasChildNodes()) button.textContent = path
    }
    element.replaceWith(button)
    assets.push({ kind: embed ? "embed" : "link", path })
    targets.push(button)
  }
  return assets
}

async function render(markdown: string, revision: number): Promise<void> {
  root.setAttribute("aria-busy", "true")
  try {
    const html = await renderArticle(markdown)
    if (revision !== version) return
    // A template keeps sanitized image URLs inert until the host has resolved them.
    const template = document.createElement("template")
    template.innerHTML = html
    const assets = prepareAssets(template.content)
    root.replaceChildren(template.content)
    if (assets.length) sendToHost({ type: "resolve", version, assets })
    void renderDiagrams(revision)
  } catch (error) {
    if (revision !== version) return
    const diagnostic = document.createElement("pre")
    diagnostic.className = "preview-error"
    diagnostic.setAttribute("role", "alert")
    diagnostic.textContent = l10n.t("Cannot preview this article: {0}", String(error))
    root.replaceChildren(diagnostic)
  } finally {
    if (revision === version) root.removeAttribute("aria-busy")
  }
}

window.addEventListener("message", ({ data }: MessageEvent<PreviewResponse>) => {
  if (data.type === "render" && data.version > version) {
    version = data.version
    void render(data.markdown, version)
  } else if (data.type === "resolved" && data.version === version) {
    data.assets.forEach((result, index) => {
      const target = targets[index]
      if (target instanceof HTMLImageElement) {
        // VS Code serves workspace files to webviews over HTTPS only.
        const url = typeof result === "string" ? new URL(result) : undefined
        if (url?.protocol === "https:") target.src = url.href
        else target.title = l10n.t("Only local images inside this workspace can be previewed.")
      } else if (target instanceof HTMLButtonElement && result === true) {
        target.disabled = false
        target.title = l10n.t("Open schematic")
        target.addEventListener("click", () => {
          sendToHost({ type: "open", version: data.version, index })
        })
      }
    })
    targets = []
  }
})

sendToHost({ type: "ready" })
