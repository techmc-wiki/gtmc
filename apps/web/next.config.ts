import type * as ChildProcess from "child_process"
import type * as Fs from "node:fs"
import { availableParallelism, networkInterfaces } from "node:os"
import path from "node:path"

import {
  ARTICLE_ARTIFACTS_DIR_NAME,
  ARTICLE_ASSET_URL_PREFIX,
  MANIFEST_FILE_NAME,
} from "@gtmc/preprocess/articles/paths"
import withBundleAnalyzer from "@next/bundle-analyzer"
import createMDX from "@next/mdx"
import { wgslTurbopackRule } from "@vgpu/wgsl/next"
import type { NextConfig } from "next"
import createNextIntlPlugin from "next-intl/plugin"

const withNextIntl = createNextIntlPlugin("./i18n/request.ts")
const withMDX = createMDX({})
// Trace-exclude globs resolve from the app root (apps/web). The article and
// glossary submodules live under `content/` at the workspace root, so they are
// referenced relative to that.
const remoteArticleAssetTraceExcludes = ["../../content/articles/**", "../../.git/**"]

const buildSha: string = (() => {
  if (process.env.VERCEL_GIT_COMMIT_SHA) {
    return process.env.VERCEL_GIT_COMMIT_SHA.slice(0, 7)
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { execSync } = require("child_process") as typeof ChildProcess
    return execSync("git rev-parse --short=7 HEAD", {
      stdio: ["ignore", "pipe", "ignore"],
    })
      .toString()
      .trim()
  } catch {
    return "unknown"
  }
})()

// `pnpm bump` writes the release version into this package and tags the commit
// with it, so the committed manifest is the source of truth. Reading git tags
// instead fails on Vercel: its checkout carries no tag refs, which rendered the
// homepage version strip blank.
const appVersion: string = (() => {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { readFileSync } = require("node:fs") as typeof Fs
    const manifest = JSON.parse(
      readFileSync(path.join(process.cwd(), "package.json"), "utf-8"),
    ) as {
      version?: string
    }
    return manifest.version ? `v${manifest.version}` : "unknown"
  } catch {
    return "unknown"
  }
})()

const nextConfig: NextConfig = {
  env: {
    NEXT_PUBLIC_APP_VERSION: appVersion,
    NEXT_PUBLIC_BUILD_SHA: buildSha,
  },
  serverExternalPackages: ["papaparse"],
  experimental: {
    // Standard Vercel builders have four cores; don't oversubscribe smaller hosts.
    cpus: Math.min(4, availableParallelism()),
    useTypeScriptCli: true,
    optimizePackageImports: [
      "@codemirror/state",
      "@codemirror/view",
      "@codemirror/language",
      "@codemirror/commands",
      "@codemirror/autocomplete",
      "next-intl",
      "zod",
      "diff",
    ],
  },
  // Next allows only localhost by default. From any other address the dev server refuses its
  // WebSocket, and without it pages render but never hydrate.
  allowedDevOrigins: Object.values(networkInterfaces()).flatMap(
    (addresses) => addresses?.map(({ address }) => address) ?? [],
  ),
  cacheComponents: true,
  partialPrefetching: true,
  redirects() {
    return [
      {
        source: "/qq",
        destination: "https://qm.qq.com/q/OzhZSSm6A4",
        statusCode: 301,
      },
      {
        source: "/gh",
        destination: "https://github.com/techmc-wiki/gtmc",
        statusCode: 301,
      },
    ]
  },
  // Trace from the workspace root so files above apps/web (the content/
  // submodules) can be represented in route traces. Keep this aligned with
  // turbopack.root below.
  outputFileTracingRoot: path.join(__dirname, "..", ".."),
  outputFileTracingIncludes: {
    "/*": [`data/${MANIFEST_FILE_NAME}`],
    "/\\[locale\\]/articles/\\[\\[\\.\\.\\.slug\\]\\]": [
      `data/${ARTICLE_ARTIFACTS_DIR_NAME}/**`,
      "data/microtiming-index.json",
    ],
    "/\\[locale\\]/microtiming": ["data/microtiming-index.json"],
    "/\\[locale\\]/microtiming/\\[\\.\\.\\.path\\]": ["data/microtiming-index.json"],
    "/\\[locale\\]/glossary": ["data/glossary*.json"],
    "/api/glossary": ["data/glossary*.json"],
    "/api/properties": ["../../content/properties/data/*.json"],
    "/\\[locale\\]/properties": ["../../content/properties/data/block_data.json"],
    // The draft editor renders the contribution guides staged by
    // scripts/stage-draft-guides.ts.
    "/\\[locale\\]/draft/\\[id\\]": ["data/contributing/*.md"],
  },
  outputFileTracingExcludes: {
    "/api/og/articles/\\[\\.\\.\\.slug\\]": remoteArticleAssetTraceExcludes,
    "/api/litematica-assets/\\[\\.\\.\\.path\\]": ["../../content/articles/**", "../../.git/**"],
    "/\\[locale\\]/glossary/**": ["../../content/glossary/**"],
  },
  turbopack: {
    // Align with outputFileTracingRoot above; the workspace lockfile and any
    // linked packages live above apps/web.
    root: path.join(__dirname, "..", ".."),
    rules: {
      "*.wgsl": wgslTurbopackRule({ minify: true }),
    },
    resolveAlias: {
      // Nucleation's Node <22 fallback imports `fs`, so browser bundles use
      // a stub while server bundles retain the real module.
      fs: {
        browser: "./lib/nucleation/fs-browser-stub.mjs",
      },
      "node:fs": {
        browser: "./lib/nucleation/fs-browser-stub.mjs",
      },
    },
  },
  async headers() {
    return [
      {
        // Content-addressed article assets: the build only emits
        // hash-prefixed paths under the public article asset directory, so a
        // URL can never change bytes.
        source: `${ARTICLE_ASSET_URL_PREFIX}/:path*`,
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
        ],
      },
      {
        // Published simulation objects are content-addressed by SHA-256, so a
        // URL can never change bytes either.
        source: "/microtiming-assets/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
        ],
      },
      {
        source: "/:path*",
        headers: [
          {
            key: "X-Content-Type-Options",
            value: "nosniff",
          },
          {
            key: "X-Frame-Options",
            value: "SAMEORIGIN",
          },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
        ],
      },
    ]
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "avatars.githubusercontent.com",
        pathname: "/u/**",
      },
      {
        protocol: "https",
        hostname: "github.com",
        pathname: "/*.png",
      },
      {
        protocol: "https",
        hostname: "i0.hdslb.com",
        pathname: "/bfs/face/**",
      },
      {
        protocol: "https",
        hostname: "i1.hdslb.com",
        pathname: "/bfs/face/**",
      },
      {
        protocol: "https",
        hostname: "i.ibb.co",
        pathname: "/cSY4MKpg/*",
      },
      {
        protocol: "https",
        hostname: "www.xhbsh.top",
        pathname: "/img/**",
      },
      {
        protocol: "https",
        hostname: "zh.minecraft.wiki",
        pathname: "/images/**",
      },
      {
        protocol: "https",
        hostname: "raw.githubusercontent.com",
        pathname: "/techmc-wiki/Articles/**",
      },
    ],
  },
}

const config =
  process.env.ANALYZE === "true" ? withBundleAnalyzer({ enabled: true })(nextConfig) : nextConfig

export default withNextIntl(withMDX(config))
