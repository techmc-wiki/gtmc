import * as vscode from "vscode"

export interface ArticleLocation {
  /** Undefined for a file outside the workspace. */
  root: vscode.Uri | undefined
  /** Relative to `root`, or the file name without one. */
  path: string
  inArticles: boolean
}

/** The Articles repository of a file: the workspace folder, or the submodule inside the website's. */
export function articleLocation(uri: vscode.Uri): ArticleLocation {
  let root = vscode.workspace.getWorkspaceFolder(uri)?.uri
  let path = root
    ? uri.path.slice(root.path.length).replace(/^\//, "")
    : uri.path.slice(uri.path.lastIndexOf("/") + 1)
  if (root && path.startsWith("content/articles/")) {
    root = vscode.Uri.joinPath(root, "content", "articles")
    path = path.slice("content/articles/".length)
  }
  return {
    root,
    path,
    inArticles: !!root && /\/articles\/?$/i.test(root.path) && !path.startsWith("."),
  }
}
