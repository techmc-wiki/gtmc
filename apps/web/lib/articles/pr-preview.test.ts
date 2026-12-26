import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, test, vi } from "vite-plus/test"

import { PreviewArticle } from "@/components/preview/preview-article"

import {
  getPullRequestPreview,
  parseArticlePullRequest,
  previewUrl,
  type PullRequestPreview,
} from "./pr-preview"

const revision = "1".repeat(40)
const blob = "2".repeat(40)
const path = "chapter/clock speed.en.md"
const pull = {
  number: 42,
  title: "Clock speed",
  changed_files: 1,
  base: { repo: { full_name: "techmc-wiki/Articles", private: false } },
  head: { repo: { full_name: "alice/Articles-fork", private: false }, sha: revision, ref: "work" },
}
const change = { filename: path, sha: blob, status: "modified" }
const article = {
  type: "file",
  path,
  sha: blob,
  size: 7,
  encoding: "base64",
  content: Buffer.from("# Clock").toString("base64"),
}

const preview: PullRequestPreview = {
  number: 42,
  title: pull.title,
  revision,
  repository: pull.head.repo.full_name,
  paths: new Set([path, "chapter/下一页.zh.md"]),
  truncated: false,
}

function render(text: string) {
  return renderToStaticMarkup(
    createElement(PreviewArticle, { preview, article: { path, text }, locale: "en" }),
  )
}

test("accepts copied article PR links and numbers, but not issues or other repositories", () => {
  for (const value of [
    " 42 ",
    "#42",
    "https://github.com/techmc-wiki/articles/pull/42/files#diff-a",
  ]) {
    expect(parseArticlePullRequest(value)).toBe(42)
  }
  for (const value of [
    "https://github.com/techmc-wiki/Articles/issues/42",
    "https://github.com/other/Articles/pull/42",
    "https://github.com/techmc-wiki/Articles/pull/42extra",
    "https://example.org/techmc-wiki/Articles/pull/42",
    "0",
    "#12345678901",
    "4e2",
  ]) {
    expect(parseArticlePullRequest(value)).toBeNull()
  }
})

describe("Articles pull request preview", () => {
  const fetch = vi.fn<typeof globalThis.fetch>()

  beforeEach(() => {
    vi.stubGlobal("fetch", fetch)
    vi.stubEnv("GITHUB_PUBLIC_REPO_PAT", "test-credential")
  })

  afterEach(() => {
    fetch.mockReset()
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  test("indexes renamed files across pages without linking deleted, reserved or unsafe paths", async () => {
    fetch.mockResolvedValueOnce(Response.json({ ...pull, changed_files: 102 }))
    fetch.mockResolvedValueOnce(
      Response.json([
        change,
        { ...change, filename: "gone.md", status: "removed" },
        { ...change, filename: "chapter/_private/readme.md" },
        { ...change, filename: ".github/CONTRIBUTING.md" },
        { ...change, filename: "chapter/../../private.md" },
        ...Array.from({ length: 95 }, (_, index) => ({ ...change, filename: `${index}.png` })),
      ]),
    )
    fetch.mockResolvedValueOnce(
      Response.json([
        {
          ...change,
          filename: "chapter/下一页.zh.md",
          status: "renamed",
          previous_filename: "old.md",
        },
        { ...change, filename: "code.mdx" },
      ]),
    )
    const result = await getPullRequestPreview("42")
    if (typeof result === "string") throw new Error(result)
    expect([...result.paths].map((name) => previewUrl("zh", result.number, name))).toEqual([
      "/zh/preview/pr/42/chapter/clock%20speed.en.md",
      "/zh/preview/pr/42/chapter/%E4%B8%8B%E4%B8%80%E9%A1%B5.zh.md",
    ])
    expect(String(fetch.mock.calls[2][0])).toContain("page=2")
  })

  test("lists articles when GitHub returns the lowercase base repository for PR 42", async () => {
    const base = { repo: { ...pull.base.repo, full_name: "techmc-wiki/articles" } }
    fetch.mockResolvedValueOnce(Response.json({ ...pull, base }))
    fetch.mockResolvedValueOnce(Response.json([change]))
    expect(await getPullRequestPreview("42")).toMatchObject({ paths: new Set([path]) })
  })

  test("reads the fork's immutable head, ignoring URLs and branch names in the change list", async () => {
    fetch.mockResolvedValueOnce(Response.json(pull))
    fetch.mockResolvedValueOnce(
      Response.json([{ ...change, raw_url: "https://other.example/steal" }]),
    )
    fetch.mockResolvedValueOnce(Response.json(article))
    const result = await getPullRequestPreview("42", path.split("/"))
    expect(result).toMatchObject({ revision, article: { path, text: "# Clock" } })
    expect(JSON.stringify(result)).not.toContain("test-credential")
    expect(fetch.mock.calls.map(([url]) => String(url))).toEqual([
      "https://api.github.com/repos/techmc-wiki/Articles/pulls/42",
      "https://api.github.com/repos/techmc-wiki/Articles/pulls/42/files?per_page=100&page=1",
      `https://api.github.com/repos/alice/Articles-fork/contents/chapter/clock%20speed.en.md?ref=${revision}`,
    ])
    for (const [, init] of fetch.mock.calls) expect(init?.redirect).toBe("error")
  })

  test.each(["Chunk/区块保存抑制.zh.md", "区块/clock speed.en.md"])(
    "opens %s from both Unicode and percent-encoded route segments",
    async (filename) => {
      const segments = filename.split("/")
      const encoded = segments.map((part) => encodeURIComponent(part))
      for (const parts of [segments, encoded]) {
        fetch.mockResolvedValueOnce(Response.json(pull))
        fetch.mockResolvedValueOnce(Response.json([{ ...change, filename }]))
        fetch.mockResolvedValueOnce(Response.json({ ...article, path: filename }))

        expect(await getPullRequestPreview("42", parts)).toMatchObject({
          article: { path: filename, text: "# Clock" },
        })
        expect(fetch.mock.calls.at(-1)?.[0]).toBe(
          `https://api.github.com/repos/alice/Articles-fork/contents/${encoded.join("/")}?ref=${revision}`,
        )
      }
    },
  )

  test("rejects an issue number, a different repository and a missing or private fork", async () => {
    fetch.mockResolvedValueOnce(new Response(null, { status: 404 }))
    expect(await getPullRequestPreview("42")).toBe("missing")
    for (const overrides of [
      { base: { repo: { full_name: "alice/articles", private: false } } },
      { base: { repo: { full_name: "techmc-wiki/articles-fork", private: false } } },
      { head: { sha: revision, repo: null } },
      { head: { sha: revision, repo: { full_name: "alice/Other", private: true } } },
      { head: { sha: revision, repo: { full_name: "alice/..", private: false } } },
      { head: { ...pull.head, sha: "main" } },
    ]) {
      fetch.mockResolvedValueOnce(Response.json({ ...pull, ...overrides }))
      expect(await getPullRequestPreview("42")).toBe("missing")
    }
  })

  test("blocks hostile route inputs before looking up a pull request", async () => {
    for (const number of ["0", "-42", "42/../../other", "42?ref=main", "4e2"]) {
      expect(await getPullRequestPreview(number)).toBe("missing")
    }
    for (const parts of [
      ["..", "x.md"],
      ["", "x.md"],
      [".github", "x.md"],
      ["a/b.md"],
      ["%2e%2e", "x.md"],
      ["%5Fprivate", "x.md"],
      ["a%2Fb.md"],
      ["a%5cb.md"],
      ["clock%2520speed.en.md"],
      ["bad%ZZ.md"],
      ["%E4%B8.md"],
      ["..\\x.md"],
      ["foo.md?ref=main.md"],
      ["\u0000.md"],
      ["file.ts"],
      ["x.mdx"],
    ]) {
      expect(await getPullRequestPreview("42", parts)).toBe("missing")
    }
    expect(fetch).not.toHaveBeenCalled()
  })

  test.each(["removed", "unchanged", "unlisted"])(
    "does not fetch a %s article from the head",
    async (status) => {
      fetch.mockResolvedValueOnce(Response.json(pull))
      fetch.mockResolvedValueOnce(
        Response.json([
          status === "unlisted" ? { ...change, filename: "different.md" } : { ...change, status },
        ]),
      )
      expect(await getPullRequestPreview("42", path.split("/"))).toBe("missing")
      expect(fetch).toHaveBeenCalledTimes(2)
    },
  )

  test("does not expose upstream errors or retry a rate-limited request", async () => {
    fetch.mockResolvedValueOnce(new Response("Private upstream diagnostics", { status: 403 }))
    expect(await getPullRequestPreview("42")).toBe("unavailable")
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  test("never mixes revisions or renders a file beyond the Contents API limit", async () => {
    for (const source of [
      { ...article, sha: "3".repeat(40) },
      { ...article, size: 2_000_000, encoding: "none", content: "" },
    ]) {
      fetch.mockResolvedValueOnce(Response.json(pull))
      fetch.mockResolvedValueOnce(Response.json([change]))
      fetch.mockResolvedValueOnce(Response.json(source))
      expect(await getPullRequestPreview("42", path.split("/"))).toBe(
        source.sha === blob ? "too-large" : "changed",
      )
    }
  })
})

describe("hosted preview HTML", () => {
  test("renders GTMC syntax, math and encoded paths at the same fork revision", () => {
    const html = render(`---
title: Clock
banner: { src: ../assets/banner.png }
---
> [!TIP]
> Signal **strength**

$2^3$

![Clock](../assets/clock%20face.webp)

![[图.png]]

[Next](下一页.zh.md)`)
    const origin = `https://raw.githubusercontent.com/alice/Articles-fork/${revision}`
    expect(html).toContain("<aside")
    expect(html).toContain("<strong>strength</strong>")
    expect(html).toContain('class="katex"')
    expect(html).toContain(`src="${origin}/assets/banner.png"`)
    expect(html).toContain(`src="${origin}/assets/clock%20face.webp"`)
    expect(html).toContain(`src="${origin}/chapter/%E5%9B%BE.png"`)
    expect(html).toContain('href="/en/preview/pr/42/chapter/%E4%B8%8B%E4%B8%80%E9%A1%B5.zh.md"')
  })

  test("drops active elements, arbitrary properties and scripts while retaining safe text and links", () => {
    const html = render(`---
title: '<img src=x onerror=alert(1)>'
banner: { src: 'https://tracker.example/beacon.png' }
---
<script>alert(1)</script>
<style>body{display:none}</style>
<iframe srcdoc="<script>alert(1)</script>"></iframe>
<svg><a href="javascript:alert(1)">SVG</a></svg>
<form action="https://tracker.example"><input autofocus></form>
<div onmouseover="alert(1)" style="position:fixed" class="fixed" id="location">Safe text</div>
<a href="jav&#x61;script:alert(1)" onclick="alert(1)">Bad link</a>
<img src="local.png" onerror="alert(1)" srcset="https://tracker.example/a.png 2x">

[bad](data:text/html,bad) [other](//tracker.example) [good](https://example.org/page)

::ponder{src="https://tracker.example/module.js"}

::litematica{url="https://tracker.example/scene.litematic"}`)
    expect(html).toContain("Safe text")
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;")
    expect(html).toContain('href="https://example.org/page"')
    expect(html).toContain(
      `src="https://raw.githubusercontent.com/alice/Articles-fork/${revision}/chapter/local.png"`,
    )
    expect(html).not.toMatch(
      /<(?:script|style|iframe|svg|form|input|ponderviewer|litematicaviewer)\b/i,
    )
    expect(html).not.toMatch(
      /<[^>]*\s(?:on\w+|srcset|style)=|class="fixed"|id="location"|tracker\.example/i,
    )
    expect(html).not.toMatch(/(?:href|src)="(?:javascript|data):/i)
  })

  test("disallows executable frontmatter and untrusted KaTeX commands", () => {
    const html = render(String.raw`---js
({title: 'Not YAML'})
---

$\href{javascript:alert(1)}{bad}$`)
    expect(html).not.toContain("<h1")
    expect(html).not.toContain("<a ")
    expect(html).toContain("katex")
  })

  test("rejects remote images, escaped traversal, active formats and disguised URL schemes", () => {
    const html = render(
      [
        "https://tracker.example/remote.jpg",
        "//tracker.example/p.png",
        "data:image/png;base64,a",
        "../../../escape.png",
        "%2e%2e/%2e%2e/x.png",
        "%252e%252e/x.png",
        "..%5c..%5cx.png",
        "icon.svg",
        "../page.html",
        "http%3A%2F%2Ftracker.example/p.png",
        "local.png?redirect=other.jpg",
      ]
        .map((src) => `![image](${src})`)
        .join("\n\n"),
    )
    expect(html).not.toContain("<img")
    expect(html).not.toContain("<link")
  })
})
