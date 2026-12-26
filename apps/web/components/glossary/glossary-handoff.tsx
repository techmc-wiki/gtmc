"use client"

import { Copy, Download, ExternalLink, RefreshCw } from "lucide-react"
import { useTranslations } from "next-intl"
import { use, useState } from "react"

import { isGlossaryRevisionCurrentAction } from "@/actions/glossary-export"
import { IconButton } from "@/components/ui/icon-button"
import { Button } from "@/components/ui/shadcn/button"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/shadcn/tabs"
import type { GlossaryLineChange, PreparedGlossary, ReadyGlossary } from "@/lib/glossary/revision"
import { GLOSSARY_SOURCE_FILENAME } from "@/lib/glossary/source"

function downloadCsv(csv: string) {
  const file = new Blob([csv], { type: "text/csv;charset=utf-8" })
  const link = document.createElement("a")
  const url = URL.createObjectURL(file)
  link.href = url
  link.download = GLOSSARY_SOURCE_FILENAME
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}

function LineChangePreview({ change }: { change: GlossaryLineChange }) {
  const t = useTranslations("Glossary")
  return (
    <dl className="space-y-3">
      <div>
        <dt className="text-muted-foreground">
          {t("handoffCurrentLine", { line: String(change.line) })}
        </dt>
        <dd className="border-border mt-1 max-h-32 overflow-y-auto border p-2 font-mono text-xs wrap-anywhere whitespace-pre-wrap">
          {change.before}
        </dd>
      </div>
      <div>
        <dt className="text-muted-foreground">{t("handoffNewLine")}</dt>
        <dd className="border-border mt-1 max-h-32 overflow-y-auto border p-2 font-mono text-xs wrap-anywhere whitespace-pre-wrap">
          {change.after}
        </dd>
      </div>
    </dl>
  )
}

function CopyStep({
  csv,
  lineChange,
  prepared,
  checking,
  onPreparedChange,
  onRefresh,
}: {
  csv: string
  /** Copies this line instead of the full CSV. */
  lineChange: GlossaryLineChange | undefined
  prepared: boolean
  checking: boolean
  onPreparedChange: (prepared: boolean) => void
  onRefresh: () => void
}) {
  const t = useTranslations("Glossary")
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle")
  const copyLabel = lineChange ? "handoffCopyLine" : "copyCsv"

  async function copy() {
    try {
      await navigator.clipboard.writeText(lineChange?.after ?? csv)
      onPreparedChange(true)
      setCopyState("copied")
    } catch (error) {
      console.error("Failed to write to clipboard:", error)
      setCopyState("failed")
      // The new line is on screen and can be copied by hand.
      onPreparedChange(lineChange !== undefined)
    }
  }

  function download() {
    downloadCsv(csv)
    onPreparedChange(true)
    setCopyState("idle")
  }

  return (
    <li className="space-y-3">
      <p>{t(lineChange ? "handoffLineCopyStep" : "handoffFileCopyStep")}</p>
      {lineChange && <LineChangePreview change={lineChange} />}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant={prepared ? "outline" : "default"} onClick={copy}>
          <Copy aria-hidden="true" />
          <span aria-live="polite">{t(copyState === "copied" ? "handoffCopied" : copyLabel)}</span>
        </Button>
        {!lineChange && (
          <Button variant="outline" onClick={download}>
            <Download aria-hidden="true" />
            {t("downloadCsv")}
          </Button>
        )}
        <IconButton
          variant="outline"
          disabled={checking}
          onClick={onRefresh}
          label={t("refreshCsv")}>
          <RefreshCw aria-hidden="true" />
        </IconButton>
      </div>
      {copyState === "failed" && (
        <p role="alert" className="text-destructive">
          {t(lineChange ? "handoffLineCopyFailed" : "copyFailed")}
        </p>
      )}
    </li>
  )
}

type OpenStatus = "idle" | "checking" | "opened" | "blocked" | "stale" | "unverified"

function OpenGitHubStep({
  prepared,
  status,
  onOpen,
}: {
  prepared: boolean
  status: OpenStatus
  onOpen: () => void
}) {
  const t = useTranslations("Glossary")
  const checking = status === "checking"
  return (
    <li className="space-y-3">
      <p>{t("handoffOpenStep")}</p>
      <Button
        variant={prepared && status !== "opened" ? "default" : "outline"}
        disabled={!prepared || checking}
        onClick={onOpen}>
        {t(checking ? "handoffChecking" : "handoffOpen")}
        <ExternalLink aria-hidden="true" />
      </Button>
      {status === "opened" && <output className="block">{t("handoffOpened")}</output>}
      {(status === "blocked" || status === "unverified") && (
        <p role="alert" className="text-destructive">
          {t(status === "blocked" ? "handoffPopupBlocked" : "handoffUnverified")}
        </p>
      )}
    </li>
  )
}

interface HandoffProps {
  editUrl: string
  /** A copy was made before the last refresh and must not be used. */
  recopy: boolean
  refresh: (recopy: boolean) => void
}

function HandoffSteps({
  result,
  editUrl,
  recopy,
  refresh,
}: HandoffProps & { result: ReadyGlossary }) {
  const t = useTranslations("Glossary")
  const [mode, setMode] = useState<"line" | "file">(result.lineChange ? "line" : "file")
  // The clipboard holds one copy at a time, so preparing one mode invalidates the other.
  const [preparedMode, setPreparedMode] = useState<typeof mode | null>(null)
  const [status, setStatus] = useState<OpenStatus>("idle")

  async function openGitHub() {
    // Browsers block tabs that open after an await, so open it first and navigate later.
    const tab = window.open("", "_blank")
    if (!tab) {
      setStatus("blocked")
      return
    }
    tab.document.title = t("handoffChecking")
    tab.document.body.textContent = t("handoffChecking")
    setStatus("checking")
    const current = await isGlossaryRevisionCurrentAction(result.revision).catch(() => null)
    if (!current) {
      tab.close()
      setStatus(current === false ? "stale" : "unverified")
      return
    }
    if (tab.closed) {
      setStatus("idle")
      return
    }
    tab.opener = null
    tab.location.replace(editUrl)
    setStatus("opened")
  }

  if (status === "stale") {
    return (
      <div role="alert" className="border-warning/40 bg-warning/10 space-y-3 border p-4">
        <p>{t("handoffStale")}</p>
        <Button onClick={() => refresh(true)}>
          <RefreshCw aria-hidden="true" />
          {t("handoffRefresh")}
        </Button>
      </div>
    )
  }

  const lineChange = mode === "line" ? result.lineChange : undefined
  const prepared = preparedMode === mode
  const checking = status === "checking"
  const steps = (
    <ol className="list-decimal space-y-5 pl-5">
      <CopyStep
        csv={result.csv}
        lineChange={lineChange}
        prepared={prepared}
        checking={checking}
        onPreparedChange={(next) => setPreparedMode(next ? mode : null)}
        onRefresh={() => refresh(recopy || preparedMode !== null)}
      />
      <OpenGitHubStep prepared={prepared} status={status} onOpen={openGitHub} />
      <li>
        {lineChange
          ? t("handoffLinePasteStep", { line: String(lineChange.line) })
          : t("handoffFilePasteStep")}
      </li>
      <li>
        {lineChange
          ? t("handoffLineInspectStep", { line: String(lineChange.line) })
          : t("handoffFileInspectStep")}
      </li>
      <li>{t("handoffBranchStep")}</li>
      <li className="space-y-3">
        <p>{t("handoffPullRequestStep")}</p>
        {status === "opened" && (
          <a
            href={result.pullsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="focus-ring text-info inline-flex min-h-11 items-center gap-1 underline underline-offset-4">
            {t("handoffFindPullRequest")}
            <ExternalLink className="size-3.5" aria-hidden="true" />
          </a>
        )}
      </li>
    </ol>
  )

  return (
    <div className="space-y-4">
      {recopy && preparedMode === null && (
        <p role="alert" className="text-warning">
          {t("handoffRecopy")}
        </p>
      )}
      {result.lineChange ? (
        <Tabs
          value={mode}
          onValueChange={(value) => {
            if (value !== "line" && value !== "file") return
            setMode(value)
            setStatus("idle")
          }}
          className="gap-4">
          <TabsList aria-label={t("handoffMethod")} className="flex-wrap">
            {(["line", "file"] as const).map((id) => (
              <TabsTrigger key={id} value={id} disabled={checking} className="min-h-11">
                {t(id === "line" ? "handoffLineTab" : "handoffFileTab")}
              </TabsTrigger>
            ))}
          </TabsList>
          {/* The key also clears the copy feedback when the mode changes. */}
          <TabsContent key={mode} value={mode}>
            {steps}
          </TabsContent>
        </Tabs>
      ) : (
        steps
      )}
      <p className="text-muted-foreground">{t("handoffKeepDraft")}</p>
    </div>
  )
}

/** Suspends until the CSV is prepared. Remount it with a new `key` for each new result. */
export function GlossaryHandoff({
  result: pendingResult,
  ...props
}: HandoffProps & { result: Promise<PreparedGlossary | null> }) {
  const t = useTranslations("Glossary")
  const result = use(pendingResult)
  if (result?.status === "ready") return <HandoffSteps result={result} {...props} />

  const { editUrl, recopy, refresh } = props
  const canEditByHand = !result || result.status === "conflict"
  return (
    <div className="space-y-3">
      {!result && (
        <p role="alert" className="text-destructive">
          {t("csvUnavailable")}
        </p>
      )}
      {result?.status === "invalid" && <p role="alert">{t("invalidOperations")}</p>}
      {result?.status === "unchanged" && <output>{t("csvUnchanged")}</output>}
      {result?.status === "conflict" && (
        <p role="alert" className="text-warning wrap-anywhere">
          {t("csvConflict", { term: result.term })}
        </p>
      )}
      {recopy && <p>{t("handoffDiscardCopy")}</p>}
      {canEditByHand && <p>{t("handoffManualEdit")}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" onClick={() => refresh(recopy)}>
          <RefreshCw aria-hidden="true" />
          {t("refreshCsv")}
        </Button>
        {canEditByHand && (
          <Button
            variant="outline"
            render={
              <a
                href={editUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={t("editOnGitHub")}
              />
            }>
            {t("editOnGitHub")}
            <ExternalLink aria-hidden="true" />
          </Button>
        )}
      </div>
    </div>
  )
}
