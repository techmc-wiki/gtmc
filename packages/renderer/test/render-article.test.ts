import { describe, expect, test } from "vite-plus/test"

import { renderArticle } from "../src"

describe("renderArticle", () => {
  test("renders frontmatter once and retains directive offsets in the body", async () => {
    const html = await renderArticle(
      [
        "\uFEFF---",
        'title: "The <script> title"',
        "banner: {src: ./cover.png, alt: Cover}",
        "slug: old-slug",
        "---",
        "# Stale title",
        "",
        "## Mechanics :advanced",
        "",
        "> [!WARNING]",
        "> 中文GTMC :bright-blue[water] and :hidden[spoiler]",
        "",
        "[@Author] :unknown[keep me]",
      ].join("\r\n"),
    )
    expect(html).toMatch(/<h1[^>]*>The .*script.* title<\/h1>/)
    expect(html).not.toMatch(/<script\b|Stale title|old-slug/i)
    expect(html).toContain('src="./cover.png"')
    expect(html).toContain('data-advanced-section="true"')
    expect(html).toContain('data-callout="warning"')
    expect(html).toContain("中文 GTMC")
    expect(html).toContain("<ansi-color-bright-blue>water</ansi-color-bright-blue>")
    expect(html).toMatch(/<hidden[^>]*>spoiler<\/hidden>/)
    expect(html).toContain('data-person-key="Author"')
    expect(html).toContain(":unknown[keep me]")
  })

  test("keeps the article visible during an invalid frontmatter edit", async () => {
    const html = await renderArticle("---\ntitle: [\n---\n\n**Article body**")
    expect(html).toContain("<strong>Article body</strong>")
    expect(html).not.toContain("title: [")
  })

  test("preserves local references without turning code samples or Ponder modules into embeds", async () => {
    const html = await renderArticle(
      [
        "![plan](../figures/a%20b.png) [file](data/farm.litematic)",
        '::litematica{url="articles/data/farm.litematic" onclick="attack()" style="display:none"}',
        '::ponder{src="data/scene.ponder.ts"}',
        '```text\n::litematica{url="example.litematic"}\n```',
        '```mermaid\nflowchart LR\nA["中文GTMC"] --> B\n```',
      ].join("\n\n"),
    )
    expect(html).toContain('src="../figures/a%20b.png"')
    expect(html).toContain('href="data/farm.litematic"')
    expect(html).toContain('<litematicaviewer url="articles/data/farm.litematic"')
    expect(html).not.toMatch(/<litematicaviewer[^>]*example|onclick|display:none|<ponderviewer/)
    expect(html).toContain('::litematica{url="example.litematic"}')
    expect(html).toContain("data/scene.ponder.ts")
    expect(html).toMatch(/<mermaid-diagram[^>]*>flowchart LR\nA\["中文GTMC"\]/)
  })

  test("isolates authors' HTML, classes, styles and active content from generated markup", async () => {
    const html = await renderArticle(
      [
        '<script>attack()</script><style>@import "bad.css"</style>',
        '<svg><a href="javascript:attack()">click</a></svg>',
        '<iframe srcdoc="attack()"></iframe>',
        '<span class="katex" style="position:fixed;background:url(bad)" onclick="attack()">safe</span>',
        '<img src="photo.png" srcset="https://bad/image.png 2x" onerror="attack()">',
        '<form><input type="submit" formaction="https://bad/"></form>',
        "[target](#top)\n\n# Top",
      ].join("\n\n"),
    )
    expect(html).toContain("<span>safe</span>")
    expect(html).toContain('src="photo.png"')
    expect(html).not.toMatch(
      /<(?:script|style|svg|iframe|form|input)\b|style=|srcset|attack\(|bad\.css/,
    )
    expect(html).toContain('id="gtmc-content-top"')
    expect(html).toContain('href="#gtmc-content-top"')
  })

  test("blocks executable and disguised URLs, remote image loads and escaping embeds", async () => {
    const html = await renderArticle(
      [
        "[link](https://example.org/guide)",
        "[run](command:extension.run) [external](vscode://open/file)",
        "[data](data:text/html,hello) [js](javascript:alert(1))",
        '<a href="java&#9;script:attack()">hidden</a> <a href="//bad">external</a>',
        '<a href="%6aavascript%3aalert(1)">encoded</a> <a href="/\\bad">external</a>',
        "![](https://bad/remote.png) ![](data:image/png;base64,abc) ![](%2f%2fbad/a.png)",
        '::litematica{url="https://bad/remote.litematic"}',
        '::litematica{url="%2e%2e/escape.litematic"}',
      ].join("\n\n"),
    )
    expect(html.match(/href="[^"]*"/g)).toEqual(['href="https://example.org/guide"'])
    expect(html).not.toMatch(/<img\b|<litematicaviewer\b/)
  })

  test("keeps rooted paths and file names that contain an encoded ? or #", async () => {
    const html = await renderArticle(
      [
        "![](./img/红石%20%231.png) ![](/img/a%3F.png?raw=1#top)",
        "[farm](/Mechanics/farm.litematic) [guide](/A/Intro.zh.md#rails)",
        '::litematica{url="/Mechanics/farm.litematic"}',
        "![](/%2fbad/a.png) ![](/\\bad/a.png) ![](a%253F.png) ![](a.txt?b.png)",
        '::litematica{url="/Mechanics/../../farm.litematic"}',
      ].join("\n\n"),
    )
    expect(html.match(/<img\b/g)).toHaveLength(2)
    expect(html).toContain("/img/a%3F.png?raw=1#top")
    expect(html.match(/href="[^"]*"/g)).toEqual([
      'href="/Mechanics/farm.litematic"',
      'href="/A/Intro.zh.md#rails"',
    ])
    expect(html.match(/<litematicaviewer\b/g)).toHaveLength(1)
  })

  test("checks each nested link and shows only authored text for blocked images", async () => {
    const html = await renderArticle(
      [
        '> **<a href="%6aavascript%3aalert(1)">first</a> [guide](../docs/a%20b.md)**',
        '> <a href="%6aavascript%3aalert(1)">second</a> <a href="dir%5cbad">third</a>',
        "",
        '<a href="https://example.org/page">Read more</a>',
        "",
        "![](https://bad/missing.png) ![Site plan](https://bad/plan.png)",
      ].join("\n"),
    )
    expect(html.match(/href="[^"]*"/g)).toEqual([
      'href="../docs/a%20b.md"',
      'href="https://example.org/page"',
    ])
    expect(html).toContain("Site plan")
    expect(html).not.toContain("<img")
    expect(html.match(/Read more/g)).toEqual(["Read more"])
  })

  test("renders math and highlighted Java without allowing TeX links or HTML styles", async () => {
    const html = await renderArticle(
      [
        String.raw`$x^2$ $\href{javascript:attack()}{run}$ $\htmlStyle{position:fixed}{test}$`,
        "```java\nint tick = 5;\n\n// 中文GTMC\n```",
        "```unknown\n<script>unsafe()</script>\n```",
      ].join("\n\n"),
    )
    expect(html).toContain('class="katex"')
    expect(html).toContain("<msup>")
    expect(html).not.toMatch(/href="javascript:|style="[^"]*position:fixed|<script\b/i)
    expect(html).toContain("MC 1.20.1")
    expect(html).toContain("--shiki-dark:")
    expect(html).toContain("中文GTMC")
    expect(html).toContain("unsafe()")
  })
})
