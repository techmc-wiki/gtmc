"use client"

import { autocompletion, type CompletionContext, snippetCompletion } from "@codemirror/autocomplete"
import { markdown, markdownLanguage } from "@codemirror/lang-markdown"
import { LanguageDescription, LanguageSupport, StreamLanguage } from "@codemirror/language"
import { linter } from "@codemirror/lint"
import { getJavaFenceDiagnostics } from "@gtmc/preprocess/markdown/code-provenance"
import CodeMirror, { EditorView, type ReactCodeMirrorRef } from "@uiw/react-codemirror"
import { useTranslations } from "next-intl"
import * as React from "react"

import { useTheme } from "@/lib/theme"

const techTheme = EditorView.theme({
  "&": {
    backgroundColor: "transparent",
    color: "var(--palette-ink-muted, #000)",
    fontFamily: "var(--font-mono)",
    fontSize: "0.875rem",
    lineHeight: "1.625",
    height: "100%",
  },
  ".cm-content": {
    padding: "1.5rem",
  },
  "&.cm-focused": {
    outline: "none",
  },
  ".cm-cursor": {
    borderLeftColor: "var(--palette-ink-muted, #000)",
  },
  "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection": {
    backgroundColor: "color-mix(in oklab, var(--palette-ink-muted) 15%, transparent)",
  },
  ".cm-gutters": {
    backgroundColor: "transparent",
    color: "color-mix(in oklab, var(--palette-ink-muted) 50%, transparent)",
    border: "none",
  },
})

const editorBasicSetup = {
  lineNumbers: true,
  foldGutter: false,
  highlightActiveLine: false,
}

// Fence languages the draft editor highlights. Kept to the set authors
// actually use so every other CodeMirror grammar stays out of the build.
const draftFenceLanguages = [
  LanguageDescription.of({
    name: "Java",
    alias: ["java"],
    extensions: ["java"],
    load: () => import("@codemirror/lang-java").then((module) => module.java()),
  }),
  LanguageDescription.of({
    name: "JavaScript",
    alias: ["javascript", "js", "jsx"],
    extensions: ["js", "mjs", "cjs", "jsx"],
    load: () =>
      import("@codemirror/lang-javascript").then((module) => module.javascript({ jsx: true })),
  }),
  LanguageDescription.of({
    name: "JSON",
    alias: ["json", "jsonc"],
    extensions: ["json"],
    load: () => import("@codemirror/lang-json").then((module) => module.json()),
  }),
  LanguageDescription.of({
    name: "Markdown",
    alias: ["markdown", "md"],
    extensions: ["md", "markdown"],
    load: () => Promise.resolve(new LanguageSupport(markdownLanguage)),
  }),
  LanguageDescription.of({
    name: "Perl",
    alias: ["perl", "pl"],
    extensions: ["pl", "pm"],
    load: () =>
      import("@codemirror/legacy-modes/mode/perl").then((module) =>
        Promise.resolve(new LanguageSupport(StreamLanguage.define(module.perl))),
      ),
  }),
  LanguageDescription.of({
    name: "Properties",
    alias: ["properties", "ini"],
    extensions: ["properties", "ini"],
    load: () =>
      import("@codemirror/legacy-modes/mode/properties").then((module) =>
        Promise.resolve(new LanguageSupport(StreamLanguage.define(module.properties))),
      ),
  }),
  LanguageDescription.of({
    name: "Shell",
    alias: ["shell", "sh", "bash", "zsh"],
    extensions: ["sh", "bash", "zsh"],
    load: () =>
      import("@codemirror/legacy-modes/mode/shell").then((module) =>
        Promise.resolve(new LanguageSupport(StreamLanguage.define(module.shell))),
      ),
  }),
  LanguageDescription.of({
    name: "YAML",
    alias: ["yaml", "yml"],
    extensions: ["yaml", "yml"],
    load: () => import("@codemirror/lang-yaml").then((module) => module.yaml()),
  }),
]

export interface EditorTextareaProps {
  value: string
  onChange: (value: string) => void
  onUndo?: () => void
  onRedo?: () => void
  onPaste?: (e: React.ClipboardEvent<HTMLDivElement>) => void
  onDrop?: (e: React.DragEvent<HTMLDivElement>) => void
  onDragOver?: (e: React.DragEvent<HTMLDivElement>) => void
  onDragEnter?: (e: React.DragEvent<HTMLDivElement>) => void
  readOnly?: boolean
  saving?: boolean
  placeholder?: string
  "aria-busy"?: boolean
  lineWrap?: boolean
  canUndo?: boolean
  canRedo?: boolean
  enableSyntaxHints?: boolean
  ref?: React.Ref<ReactCodeMirrorRef>
}

const markdownSyntaxHints = [
  snippetCompletion("# ${Title}", {
    label: "heading-1",
    detail: "Markdown H1",
    info: "Insert a top-level heading",
  }),
  snippetCompletion("## ${Section}", {
    label: "heading-2",
    detail: "Markdown H2",
    info: "Insert a section heading",
  }),
  snippetCompletion("- ${item}", {
    label: "bullet-list",
    detail: "List",
    info: "Insert a bullet list item",
  }),
  snippetCompletion("- [ ] ${task}", {
    label: "task-list",
    detail: "Checklist",
    info: "Insert a markdown task item",
  }),
  snippetCompletion("> ${quote}", {
    label: "blockquote",
    detail: "Quote",
    info: "Insert a blockquote",
  }),
  snippetCompletion("[${label}](${url})", {
    label: "link",
    detail: "Link",
    info: "Insert a markdown link",
  }),
  snippetCompletion("![${alt}](${url})", {
    label: "image",
    detail: "Image",
    info: "Insert a markdown image",
  }),
  snippetCompletion("```md\n${content}\n```", {
    label: "code-fence",
    detail: "Code block",
    info: "Insert a fenced code block",
  }),
  snippetCompletion("```java mc=${1.20.1} mapping=${yarn}\n${code}\n```", {
    label: "java-source",
    detail: "Minecraft Java source",
    info: "Insert a versioned Minecraft Java code block",
  }),
  snippetCompletion("| Column | Value |\n| --- | --- |\n| ${left} | ${right} |", {
    label: "table",
    detail: "Table",
    info: "Insert a markdown table",
  }),
  snippetCompletion("$$\n${formula}\n$$", {
    label: "math-block",
    detail: "KaTeX",
    info: "Insert a math block",
  }),
] as const

const javaProvenanceHints = [
  snippetCompletion("mc=${1.20.1}", {
    label: "mc=",
    detail: "Minecraft version",
  }),
  snippetCompletion("mapping=${yarn}", {
    label: "mapping=",
    detail: "Mappings",
  }),
  snippetCompletion("decompiler=${vineflower}", {
    label: "decompiler=",
    detail: "Decompiler",
  }),
  snippetCompletion("file=${net/minecraft/Class.java}", {
    label: "file=",
    detail: "Source path (optional)",
  }),
  snippetCompletion("lines=${1-10}", {
    label: "lines=",
    detail: "Source lines (optional)",
  }),
] as const

function markdownSyntaxHintSource(context: CompletionContext) {
  const word = context.matchBefore(/[\w-]*/)
  const line = context.state.doc.lineAt(context.pos)
  const prefix = line.text.slice(0, context.pos - line.from)

  if (/^\s*(?:`{3,}|~{3,})java(?:\s+.*)?$/i.test(prefix)) {
    return {
      from: word ? word.from : context.pos,
      options: [...javaProvenanceHints],
      validFor: /[\w-]*/,
    }
  }

  if (!context.explicit) {
    const trigger = prefix.slice(-1)
    const onlyWhitespace = prefix.trim().length === 0

    if (!onlyWhitespace && !["#", "-", ">", "[", "!", "`", "|"].includes(trigger)) {
      return null
    }
  }

  return {
    from: word ? word.from : context.pos,
    options: [...markdownSyntaxHints],
    validFor: /[\w-]*/,
  }
}

export function EditorTextarea({
  value,
  onChange,
  onUndo,
  onRedo,
  onPaste,
  onDrop,
  onDragOver,
  onDragEnter,
  readOnly,
  saving,
  placeholder,
  lineWrap = false,
  canUndo = false,
  canRedo = false,
  enableSyntaxHints = false,
  ref,
  ...rest
}: EditorTextareaProps) {
  const t = useTranslations("Editor")
  const { resolvedTheme } = useTheme()

  const editorExtensions = React.useMemo(
    () => [
      markdown({ base: markdownLanguage, codeLanguages: draftFenceLanguages }),
      techTheme,
      ...(enableSyntaxHints
        ? [
            autocompletion({ override: [markdownSyntaxHintSource] }),
            linter((view) =>
              getJavaFenceDiagnostics(view.state.doc.toString()).map((diagnostic) => {
                let message: string
                switch (diagnostic.code) {
                  case "expected-field":
                    message = t("provenanceExpectedField")
                    break
                  case "unknown-field":
                    message = t("provenanceUnknownField", {
                      field: diagnostic.field ?? "",
                    })
                    break
                  case "duplicate-field":
                    message = t("provenanceDuplicateField", {
                      field: diagnostic.field ?? "",
                    })
                    break
                  case "empty-value":
                    message = t("provenanceEmptyValue", {
                      field: diagnostic.field ?? "",
                    })
                    break
                  case "invalid-minecraft-version":
                    message = t("provenanceInvalidMinecraftVersion")
                    break
                  case "invalid-tool":
                    message = t("provenanceInvalidTool", {
                      field: diagnostic.field ?? "tool",
                    })
                    break
                  case "invalid-file":
                    message = t("provenanceInvalidFile")
                    break
                  case "invalid-lines":
                    message = t("provenanceInvalidLines")
                    break
                }
                return {
                  from: diagnostic.from,
                  to: Math.max(diagnostic.from + 1, diagnostic.to),
                  severity: "error" as const,
                  message,
                }
              }),
            ),
          ]
        : []),
      ...(lineWrap ? [EditorView.lineWrapping] : []),
    ],
    [enableSyntaxHints, lineWrap, t],
  )

  const handleKeyDownCapture = React.useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (readOnly) {
        return
      }

      const key = event.key.toLowerCase()
      const isModifierPressed = event.ctrlKey || event.metaKey
      const isUndo = isModifierPressed && !event.shiftKey && key === "z"
      const isRedo =
        isModifierPressed && ((event.shiftKey && key === "z") || (!event.shiftKey && key === "y"))

      if (isUndo && onUndo) {
        event.preventDefault()
        event.stopPropagation()

        if (canUndo) {
          onUndo()
        }
        return
      }

      if (isRedo && onRedo) {
        event.preventDefault()
        event.stopPropagation()

        if (canRedo) {
          onRedo()
        }
      }
    },
    [canRedo, canUndo, readOnly, onRedo, onUndo],
  )

  return (
    <div
      className={`custom-left-scrollbar flex w-full grow flex-col ${readOnly ? `cursor-not-allowed bg-gray-50` : `bg-transparent`} `}
      onPaste={onPaste}
      onDrop={onDrop}
      onDragOver={onDragOver}
      onDragEnter={onDragEnter}
      onKeyDownCapture={handleKeyDownCapture}
      aria-busy={saving}
      {...rest}>
      <CodeMirror
        ref={ref}
        value={value}
        height="100%"
        className="custom-left-scrollbar grow [&>.cm-editor]:h-full"
        placeholder={placeholder ?? t("bodyPlaceholder")}
        extensions={editorExtensions}
        onChange={onChange}
        readOnly={readOnly}
        editable={!readOnly}
        basicSetup={editorBasicSetup}
        theme={resolvedTheme === "dark" ? "dark" : "light"}
      />
    </div>
  )
}
