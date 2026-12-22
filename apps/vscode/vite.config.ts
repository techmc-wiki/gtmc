import type { EnvironmentOptions } from "vite"
import { defineConfig } from "vite-plus"

function bundle(name: "extension" | "preview" | "studio"): EnvironmentOptions {
  const host = name === "extension"
  return {
    consumer: "client",
    // Markdown entity decoding must not select its DOM implementation in the host worker.
    resolve: host ? { conditions: ["worker", "module", "browser", "development|production"] } : {},
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    build: {
      target: "es2022",
      emptyOutDir: host,
      emitAssets: true,
      license: { fileName: `${name}.licenses.txt` },
      // Library mode embeds referenced assets (including KaTeX fonts) in the webview CSS.
      lib: {
        name,
        entry: host ? "src/extension.ts" : `webviews/${name}.ts`,
        formats: [host ? "cjs" : "iife"],
        fileName: () => `${name}.js`,
        cssFileName: name,
      },
      rolldownOptions: {
        platform: "browser",
        external: host ? ["vscode"] : [],
        output: { codeSplitting: false },
      },
    },
  }
}

export default defineConfig({
  base: "./",
  environments: {
    client: bundle("extension"),
    preview: bundle("preview"),
    studio: bundle("studio"),
  },
  builder: {
    async buildApp(builder) {
      const { client, preview, studio } = builder.environments
      // Only the host clears dist. The webviews have disjoint output names.
      await builder.build(client)
      await Promise.all([builder.build(preview), builder.build(studio)])
    },
  },
})
