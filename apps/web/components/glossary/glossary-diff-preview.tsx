"use client"

import { diffWordsWithSpace } from "diff"
import { FileDiff } from "lucide-react"
import { useTranslations } from "next-intl"
import { Suspense, useState } from "react"

import { prepareGlossaryCsvAction } from "@/actions/glossary-export"
import { GlossaryHandoff } from "@/components/glossary/glossary-handoff"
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
import { GLOSSARY_COLUMNS } from "@/lib/glossary/csv"
import type { GlossaryEditOperation } from "@/lib/glossary/export"
import type { PreparedGlossary } from "@/lib/glossary/revision"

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
  const [request, setRequest] = useState<{
    id: number
    result: Promise<PreparedGlossary | null>
    recopy: boolean
  } | null>(null)

  function prepare(recopy: boolean) {
    const result = prepareGlossaryCsvAction(operations).catch(() => null)
    setRequest((previous) => ({ id: (previous?.id ?? 0) + 1, result, recopy }))
  }

  return (
    <Dialog onOpenChange={(open) => (open ? prepare(false) : setRequest(null))}>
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
          <div className="type-ui">
            <Suspense fallback={<output>{t("preparingCsv")}</output>}>
              <GlossaryHandoff
                key={request.id}
                result={request.result}
                recopy={request.recopy}
                editUrl={editUrl}
                refresh={prepare}
              />
            </Suspense>
          </div>
        )}
        <h3 className="type-title">{t("handoffExpectedChanges")}</h3>
        {operations.map((operation) => (
          <OperationCard key={operation.slug} operation={operation} />
        ))}
      </DialogContent>
    </Dialog>
  )
}
