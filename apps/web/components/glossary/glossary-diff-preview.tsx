"use client"

import { diffWordsWithSpace } from "diff"
import { Copy, Download, ExternalLink, FileDiff, RefreshCw } from "lucide-react"
import { useTranslations } from "next-intl"
import { Suspense, use, useState } from "react"

import { prepareGlossaryCsvAction } from "@/actions/glossary-draft"
import { IconButton } from "@/components/ui/icon-button"
import { Badge } from "@/components/ui/shadcn/badge"
import { Button } from "@/components/ui/shadcn/button"
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/shadcn/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/shadcn/dialog"
import { useCopyToClipboard } from "@/hooks/use-copy-to-clipboard"
import { GLOSSARY_COLUMNS } from "@/lib/glossary/csv"
import type { GlossaryEditOperation, GlossaryExport } from "@/lib/glossary/export"
import { GLOSSARY_SOURCE_FILENAME } from "@/lib/glossary/source"

function OperationCard({ operation }: { operation: GlossaryEditOperation }) {
  const t = useTranslations("Glossary")
  const { before, after, kind } = operation
  const term = after?.["Full Form (English)"] || before?.["Full Form (English)"] || operation.slug
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle className="break-words">{term}</CardTitle>
        {kind === "edit" && <Badge variant="secondary">{t("edited")}</Badge>}
        {kind === "add" && <Badge variant="success">{t("added")}</Badge>}
        {kind === "delete" && <Badge variant="destructive">{t("deleted")}</Badge>}
      </CardHeader>
      <CardContent>
        <dl className="space-y-3">
          {GLOSSARY_COLUMNS.map((column) => {
            const original = before?.[column] ?? ""
            const proposed = after?.[column] ?? ""
            if (original === proposed) return null
            let offset = 0
            return (
              <div key={column}>
                <dt className="mono-label text-muted-foreground">{column}</dt>
                <dd className="type-ui wrap-anywhere whitespace-pre-wrap">
                  {diffWordsWithSpace(original, proposed).map((part) => {
                    offset += part.value.length
                    if (part.added) {
                      return (
                        <ins key={offset} className="bg-success/10 text-success">
                          {part.value}
                        </ins>
                      )
                    }
                    if (part.removed) {
                      return (
                        <del key={offset} className="bg-destructive/10 text-destructive">
                          {part.value}
                        </del>
                      )
                    }
                    return <span key={offset}>{part.value}</span>
                  })}
                </dd>
              </div>
            )
          })}
        </dl>
      </CardContent>
    </Card>
  )
}

function downloadCsv(csv: string) {
  const file = new Blob([csv], { type: "text/csv;charset=utf-8" })
  const link = document.createElement("a")
  const url = URL.createObjectURL(file)
  link.href = url
  link.download = GLOSSARY_SOURCE_FILENAME
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}

type ExportRequest = Promise<GlossaryExport | null>

function ExportActions({
  request,
  editUrl,
  refresh,
}: {
  request: ExportRequest
  editUrl: string
  refresh: () => void
}) {
  const t = useTranslations("Glossary")
  const { state, copy } = useCopyToClipboard()
  const result = use(request)
  const copyLabel =
    state === "copied" ? t("csvCopied") : state === "failed" ? t("copyFailed") : t("copyCsv")

  return (
    <div className="type-ui space-y-3">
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
      {result?.status === "ready" && <p>{t("csvInstructions")}</p>}
      <div className="flex flex-wrap items-center gap-2">
        {result?.status === "ready" && (
          <>
            <Button
              variant={state === "copied" ? "outline" : "default"}
              onClick={() => copy(() => result.csv)}>
              <Copy aria-hidden="true" />
              <span aria-live="polite">{copyLabel}</span>
            </Button>
            <Button variant="outline" onClick={() => downloadCsv(result.csv)}>
              <Download aria-hidden="true" />
              {t("downloadCsv")}
            </Button>
          </>
        )}
        <IconButton variant="outline" onClick={refresh} label={t("refreshCsv")}>
          <RefreshCw aria-hidden="true" />
        </IconButton>
        <Button
          variant={result?.status === "ready" && state !== "copied" ? "outline" : "default"}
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
      </div>
    </div>
  )
}

export function GlossaryDiffPreview({
  operations,
  editUrl,
  disabled,
}: {
  operations: GlossaryEditOperation[]
  editUrl: string
  disabled: boolean
}) {
  const t = useTranslations("Glossary")
  const [request, setRequest] = useState<ExportRequest | null>(null)

  function prepare() {
    setRequest(prepareGlossaryCsvAction(operations).catch(() => null))
  }

  return (
    <Dialog onOpenChange={(open) => (open ? prepare() : setRequest(null))}>
      <DialogTrigger disabled={disabled || !operations.length} render={<Button />}>
        <FileDiff aria-hidden="true" />
        {t("editorPreviewDiff")}
      </DialogTrigger>
      <DialogContent className="bg-overlay border-border top-1/2 left-1/2 max-h-[85dvh] w-[calc(100%-2rem)] max-w-3xl -translate-x-1/2 -translate-y-1/2 gap-4 overflow-y-auto p-4 sm:p-6">
        <DialogHeader className="pr-10">
          <DialogTitle>{t("editorPreviewDiff")}</DialogTitle>
          <DialogDescription>{t("editorHandoff")}</DialogDescription>
        </DialogHeader>
        {request && (
          <Suspense fallback={<output className="type-ui">{t("preparingCsv")}</output>}>
            <ExportActions request={request} editUrl={editUrl} refresh={prepare} />
          </Suspense>
        )}
        {operations.map((operation) => (
          <OperationCard key={operation.slug} operation={operation} />
        ))}
      </DialogContent>
    </Dialog>
  )
}
