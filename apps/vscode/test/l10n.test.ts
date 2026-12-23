import { getL10nJson } from "@vscode/l10n-dev"
import { expect, it } from "vite-plus/test"

import bundle from "../l10n/bundle.l10n.zh-cn.json"
import manifest from "../package.json?raw"
import names from "../package.nls.json"
import chineseNames from "../package.nls.zh-cn.json"

const sources = import.meta.glob<string>(
  ["../src/**/*.ts", "../webviews/**/*.ts", "!**/*.test.ts"],
  { query: "?raw", import: "default", eager: true },
)
const chinese: Record<string, string> = bundle

const placeholders = (text: string) => new Set(text.match(/\{\w+\}/g))

// The extractor only sees string literals passed to `l10n.t` or `vscode.l10n.t`.
it("translates every message", async () => {
  const files = Object.values(sources).map((contents) => ({ contents, extension: ".ts" }))
  const messages = await getL10nJson(files)
  expect(Object.keys(chinese).toSorted()).toEqual(Object.keys(messages).toSorted())
  for (const [message, translation] of Object.entries(chinese)) {
    expect(placeholders(translation), message).toEqual(placeholders(message))
  }
}, 30_000)

it("translates every manifest string", () => {
  const used = [...manifest.matchAll(/"%([\w.]+)%"/g)].map(([, key]) => key)
  expect(Object.keys(names).toSorted()).toEqual(used.toSorted())
  expect(Object.keys(chineseNames)).toEqual(Object.keys(names))
})
