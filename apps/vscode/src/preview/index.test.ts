import { expect, it, vi } from "vite-plus/test"
import * as vscode from "vscode"

import { articleLocation } from "../location"
import { resolveAsset } from "./index"

const { workspace, file } = vi.hoisted(() => ({
  workspace: { folder: "" },
  file: (path: string) => ({ scheme: "file", path }),
}))

vi.mock("vscode", () => ({
  Uri: {
    file,
    joinPath: (base: { path: string }, ...parts: string[]) => file([base.path, ...parts].join("/")),
  },
  workspace: { getWorkspaceFolder: () => ({ uri: file(workspace.folder) }) },
}))

it.each([
  ["the Articles repository", "/work/Articles", "/work/Articles"],
  ["the website repository", "/work/website", "/work/website/content/articles"],
])("resolves the paths that completion inserts in %s", (_, folder, articles) => {
  workspace.folder = folder
  const location = articleLocation(vscode.Uri.file(`${articles}/Rails/Intro.zh.md`))
  const resolve = (kind: "image" | "link" | "embed", path: string) =>
    resolveAsset(location, { kind, path })?.path

  expect(resolve("embed", "Mechanics/farm.litematic")).toBe(`${articles}/Mechanics/farm.litematic`)
  expect(resolve("link", "/Mechanics/farm.litematic")).toBe(`${articles}/Mechanics/farm.litematic`)
  expect(resolve("image", "../img/红石%20%231.png?raw#top")).toBe(`${articles}/img/红石 #1.png`)
  expect(resolve("image", "../../outside.png")).toBeUndefined()
  expect(resolve("image", "//host/a.png")).toBeUndefined()
})
