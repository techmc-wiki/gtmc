import type { ExtensionContext } from "vscode"

import { registerLanguage } from "./language"
import { registerPreview } from "./preview"
import { registerStudio } from "./studio"

export function activate(context: ExtensionContext): void {
  registerLanguage(context)
  registerPreview(context)
  registerStudio(context)
}
