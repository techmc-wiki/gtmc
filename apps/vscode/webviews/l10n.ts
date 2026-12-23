import { config } from "@vscode/l10n"

// Import this module first in every webview entry: modules may translate while they load.
const contents = document.getElementById("l10n")?.textContent
if (contents) config({ contents })
