<!-- prettier-ignore -->
<div align="center">

<img src="images/articles_zh_light.jpeg" width="49%" alt="Graduate Texts in Minecraft" /><img src="images/articles_zh_dark.jpeg" width="49%" alt="Graduate Texts in Minecraft" />

# Graduate Texts in Minecraft

**社区共建的技术 Minecraft 在线教科书。**

阅读入门教程、机制深析与源码解读，内容皆由社区公开编写与评审。

[![Website](https://img.shields.io/badge/site-techmc.wiki-60708F?style=flat-square&labelColor=4A5A78)](https://techmc.wiki) [![Next.js](https://img.shields.io/badge/Next.js-16-000?style=flat-square&logo=nextdotjs&logoColor=white)](https://nextjs.org) [![React](https://img.shields.io/badge/React-19-149ECA?style=flat-square&logo=react&logoColor=white)](https://react.dev) [![TypeScript](https://img.shields.io/badge/TypeScript-blue?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org) [![License](https://img.shields.io/badge/Code-Apache--2.0-yellow?style=flat-square)](LICENSE) [![Articles](https://img.shields.io/badge/Articles-CC--BY--NC--SA%204.0-lightgrey?style=flat-square)](LICENSE)

[访问网站](https://techmc.wiki) | [浏览原始文章](https://github.com/techmc-wiki/articles) | [更多 GTMC 项目](https://github.com/orgs/techmc-wiki/repositories)

<!-- README-I18N:START -->

[English](./README.md) | **中文**

<!-- README-I18N:END -->

</div>

---

## 关于

**Graduate Texts in Minecraft**（_GTMC_）是一个开放的 Minecraft 技术知识库，涵盖红石、游戏机制与引擎内部原理。任何人都能阅读，并由社区共同编写、评审。

这里有三类文章：

- **教程（Tutorials）**：面向建造者的分步讲解。
- **机制讲解（Explanations）**：从基本原理出发，剖析机制的真正运作方式。
- **源码解读（Code Analysis）**：带注释的游戏源码阅读。

内容覆盖技术玩法的方方面面：树场等量产装置、械电与元件特性、绿萌科技，以及把它们串联起来的时序与电路。在引擎层面，文章深入微时序、方块更新与更新顺序、区块加载与加载票（loading ticket）、实体 AI 与实体移动，必要之处佐以源码分析。工具章节则讲解技术存档的常用利器（Carpet、Litematica 与 masa 套件），让新手与老手都能找到入口。

最快的上手方式就是**[访问网站](https://techmc.wiki)**。想参与贡献？在 [github.dev](https://github.dev/techmc-wiki/Articles) 编辑文章，提交到自己的仓库分支，再发起拉取请求。如需边写边预览，可以在 github.dev 安装可选扩展 [GTMC 创作工具](https://marketplace.visualstudio.com/items?itemName=techmcwiki.authoring)（`techmcwiki.authoring`）。发起拉取请求后，输入编号即可[在网站上预览文章](https://www.techmc.wiki/zh/preview/pr)。

要修改术语，请登录后打开[术语编辑器](https://www.techmc.wiki/zh/glossary/edit)。修改只保存在当前浏览器中，不会同步到其他设备，清除网站数据后会丢失。改完后，编辑器会引导你导出修改并发起拉取请求。

如果更习惯用表格编辑，可以在 github.dev 打开[术语表仓库](https://github.dev/TechMC-Glossary/TechMC-Glossary)，安装可选的第三方扩展 [xlv](https://marketplace.visualstudio.com/items?itemName=vs-office.xlv)（`vs-office.xlv`）。右键点击 `TechMC Glossary.csv`，选择「打开方式…」（**Open With…**），再选择 **CSV Editor**。请勿改动表头，提交前检查差异。

在[我的贡献](https://www.techmc.wiki/zh/contributions)中可以查找自己的 Fork 或预览文章拉取请求。请用自己的 GitHub 账号提交修改，讨论和审阅都在拉取请求中进行。

> [!NOTE]
> 这是一个 monorepo。站点位于 `apps/web`，Go PDF 渲染器位于 `tools/pdfgen`，内容子模块位于 `content/`。其他 GTMC 项目见 [github.com/orgs/techmc-wiki](https://github.com/orgs/techmc-wiki/repositories)。

## 本地运行

<a href="https://skillicons.dev"><img src="https://skillicons.dev/icons?i=nextjs,react,ts,tailwind,vercel" alt="Next.js, React, TypeScript, Tailwind CSS, Vercel" /></a>

```bash
git clone https://github.com/techmc-wiki/gtmc.git
cd gtmc
vp install              # 使用项目锁定的 pnpm 版本
cp apps/web/.env.example apps/web/.env    # 配置 GitHub 登录
pnpm dev                # http://localhost:3000
```

常用脚本：

```bash
pnpm dev          # 启动开发服务器
pnpm build        # 完整生产构建（内容 + Next.js）
pnpm check        # vp check（oxfmt + oxlint）+ tsc --noEmit
pnpm test         # 运行一次 Vitest 测试套件
pnpm typecheck    # 运行 Next.js 感知的 TypeScript 检查
```

特性查询位于 `apps/web/components/properties`：查询 hook 管理 URL 状态和数据加载，筛选控件、结果和详情弹窗拆分为独立组件。它们共用的 HTTP 请求函数位于 `apps/web/lib/properties/fetcher.ts`，服务端数据集加载则保留在 `apps/web/lib/properties/data.ts`。

特性查询支持在一个枚举筛选中选择多个值，匹配任一所选值的条目都会显示；未选择值时该筛选不生效。较长的属性值会显示摘要，可展开标签或其余状态查看完整数据。

> [!TIP]
> `pnpm build` 分两个阶段执行：`build:content` 生成站点产物（文章 manifest、术语表和渲染后的内容），随后 `build:next` 基于这些产物构建站点。PDF 流程在 `build:content` 之后独立运行：`pnpm build:pdf` 把这些产物转换为 Typst 源文件，并调用 `typst compile` 输出 `tools/pdf/dist/gtmc-en.pdf` 和 `tools/pdf/dist/gtmc-zh.pdf`。构建 PDF 需要 `typst` 可执行文件位于 PATH 中（macOS 可用 `brew install typst` 安装）。`.github/workflows/pdf.yml` 执行相同步骤并将 PDF 发布到 R2。只需其中一个阶段时可单独运行。
> Vite+ 仅补充 Next.js 工具链；本项目不使用属于 Vite 的 `vp dev` 和 `vp build`。`vite.config.ts` 位于仓库根目录，直接调用 `vp check`、`vp fmt`、`vp lint` 时请在根目录执行。

---

<div align="center">

<sub>
代码：<a href="LICENSE">Apache-2.0</a> | 文章：<a href="https://creativecommons.org/licenses/by-nc-sa/4.0/">CC BY-NC-SA 4.0</a> | XeKr 的<a href="https://modrinth.com/resourcepack/xk-redstone-display">红石显示</a>：<a href="https://creativecommons.org/licenses/by-nc-nd/4.0/">CC BY-NC-ND 4.0</a>
</sub>

</div>
