import * as vscode from "vscode"

export function configureWebview(
  webview: vscode.Webview,
  extensionUri: vscode.Uri,
  view: "preview" | "studio",
  workspaceRoot?: vscode.Uri,
): void {
  const dist = vscode.Uri.joinPath(extensionUri, "dist")
  webview.options = {
    enableScripts: true,
    enableForms: false,
    localResourceRoots: workspaceRoot ? [dist, workspaceRoot] : [dist],
  }

  const nonce = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("")
  const script = webview.asWebviewUri(vscode.Uri.joinPath(dist, `${view}.js`))
  const style = webview.asWebviewUri(vscode.Uri.joinPath(dist, `${view}.css`))
  const source = webview.cspSource
  // The studio is a module that loads its texture renderer on demand. Imports inherit the nonce, but
  // the renderer requests its WebAssembly file. The policy cannot name that file alone: on desktop
  // its host contains a percent sign, which browsers reject in a source.
  const studio = view === "studio"
  // KaTeX and highlighted code use style attributes. Only the bundled script can execute.
  const policy = [
    "default-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    `script-src 'nonce-${nonce}'${studio ? " 'wasm-unsafe-eval'" : ""}`,
    ...(studio ? [`connect-src ${source}`] : []),
    `style-src ${source}`,
    "style-src-attr 'unsafe-inline'",
    `font-src ${source} data:`,
    `img-src ${source} data:`,
  ].join("; ")

  // Undefined for English and for languages without a translation.
  const { bundle } = vscode.l10n
  const strings = bundle ? JSON.stringify(bundle).replaceAll("<", String.raw`\u003c`) : ""

  webview.html = `<!doctype html>
<html lang="${bundle ? vscode.env.language : "en"}">
<head>
  <meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="${policy}">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="stylesheet" href="${style}">
</head>
<body>
  <main id="root"></main>
  <script id="l10n" type="application/json">${strings}</script>
  <script${studio ? ' type="module"' : ""} nonce="${nonce}" src="${script}"></script>
</body>
</html>`
}
