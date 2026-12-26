<!-- prettier-ignore -->
<div align="center">

<img src="images/articles_en_light.jpeg" width="49%" alt="Graduate Texts in Minecraft" /><img src="images/articles_en_dark.jpeg" width="49%" alt="Graduate Texts in Minecraft" />

# Graduate Texts in Minecraft

**A community-written online textbook on Technical Minecraft.**

Read tutorials, mechanics deep-dives, and source-code walkthroughs. All openly written and reviewed.

[![Website](https://img.shields.io/badge/site-techmc.wiki-60708F?style=flat-square&labelColor=4A5A78)](https://techmc.wiki) [![Next.js](https://img.shields.io/badge/Next.js-16-000?style=flat-square&logo=nextdotjs&logoColor=white)](https://nextjs.org) [![React](https://img.shields.io/badge/React-19-149ECA?style=flat-square&logo=react&logoColor=white)](https://react.dev) [![TypeScript](https://img.shields.io/badge/TypeScript-blue?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org) [![License](https://img.shields.io/badge/Code-Apache--2.0-yellow?style=flat-square)](LICENSE) [![Articles](https://img.shields.io/badge/Articles-CC--BY--NC--SA%204.0-lightgrey?style=flat-square)](LICENSE)

[Visit the Site](https://techmc.wiki) | [Browse Raw Articles](https://github.com/techmc-wiki/articles) | [More GTMC Projects](https://github.com/orgs/techmc-wiki/repositories)

<!-- README-I18N:START -->

**English** | [中文](./README.zh.md)

<!-- README-I18N:END -->

</div>

---

## About

**Graduate Texts in Minecraft** (_GTMC_) is an open knowledge base for the technical side of Minecraft: redstone, game mechanics, and engine internals. Anyone can read it, and the community writes and reviews it together.

You'll find three kinds of articles:

- **Tutorials**: step-by-step walkthroughs for builders.
- **Explanations**: how in-game mechanics actually work, from first principles.
- **Code Analysis**: annotated readings of the game's source.

They span the whole stack of technical play: production builds like tree farms, mechanical redstone and component behavior, slime-tech flying machines, and the timing and wiring that hold them together. On the engine side, articles dig into micro-timing, block updates and update order, chunk loading and loading tickets, and entity AI and movement, backed by source reading where it matters. Tooling chapters cover the staples of a technical setup (Carpet, Litematica, and the masa suite), so newcomers and veterans both have a way in.

The fastest way to start is to **[visit the site](https://techmc.wiki)**. To contribute, [edit articles in github.dev](https://github.dev/techmc-wiki/Articles), commit to your fork and open a pull request. For a live preview while you write, install the optional [GTMC Authoring Tools](https://marketplace.visualstudio.com/items?itemName=techmcwiki.authoring) extension (`techmcwiki.authoring`) in github.dev. After you open a pull request, you can [preview it on the site](https://www.techmc.wiki/en/preview/pr) using its number.

To change glossary terms, sign in and open the [glossary editor](https://www.techmc.wiki/en/glossary/edit). Your edits are saved only in the browser you're using, so they don't sync to other devices and are lost if you clear the site's data. When you're ready, the editor guides you through exporting your changes and opening a pull request.

If you prefer a spreadsheet, open the [glossary repository in github.dev](https://github.dev/TechMC-Glossary/TechMC-Glossary) and install the optional third-party [xlv](https://marketplace.visualstudio.com/items?itemName=vs-office.xlv) extension (`vs-office.xlv`). Right-click `TechMC Glossary.csv`, choose **Open With…**, then **CSV Editor**. Keep the header row unchanged and check the diff before you commit.

Open [My contributions](https://www.techmc.wiki/en/contributions) to find your forks or preview an article pull request. Submit changes from your own GitHub account. Discussion and review happen on the pull request.

> [!NOTE]
> This is a monorepo. You can find the website frontend in `apps/web`, the Go PDF renderer in `tools/pdfgen`, and content submodules in `content/`. Other GTMC projects are at [github.com/orgs/techmc-wiki](https://github.com/orgs/techmc-wiki/repositories).

## Running it locally

<a href="https://skillicons.dev"><img src="https://skillicons.dev/icons?i=nextjs,react,ts,tailwind,vercel" alt="Next.js, React, TypeScript, Tailwind CSS, Vercel" /></a>

```bash
git clone https://github.com/techmc-wiki/gtmc.git
cd gtmc
vp install              # uses the pinned pnpm version
cp apps/web/.env.example apps/web/.env    # configure GitHub sign-in
pnpm dev                # http://localhost:3000
```

Common scripts:

```bash
pnpm dev          # Start the dev server
pnpm build        # Full production build (content + Next.js)
pnpm check        # vp check (oxfmt + oxlint) + tsc --noEmit
pnpm test         # Run the Vitest suite once
pnpm typecheck    # Run the Next.js-aware TypeScript check
```

Property lookup supports selecting multiple enum values in one filter; entries matching any selected value are included. An empty selection leaves the filter inactive. Long property values are summarized; expand the labels or remaining states to see the full data.

---

<div align="center">

<sub>
Code: <a href="LICENSE">Apache-2.0</a> | Articles: <a href="https://creativecommons.org/licenses/by-nc-sa/4.0/">CC BY-NC-SA 4.0</a> | <a href="https://modrinth.com/resourcepack/xk-redstone-display">XK Redstone Display</a> by XeKr: <a href="https://creativecommons.org/licenses/by-nc-nd/4.0/">CC BY-NC-ND 4.0</a>
</sub>

</div>
