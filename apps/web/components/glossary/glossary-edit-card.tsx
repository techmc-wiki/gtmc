"use client"

import { ChevronDown, RotateCcw, Trash2, TriangleAlert } from "lucide-react"
import * as React from "react"

import { Badge } from "@/components/ui/shadcn/badge"
import { Button } from "@/components/ui/shadcn/button"
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/shadcn/card"
import {
  Collapsible,
  CollapsibleTrigger,
  CollapsiblePanel,
} from "@/components/ui/shadcn/collapsible"
import { Input } from "@/components/ui/shadcn/input"
import { Label } from "@/components/ui/shadcn/label"
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/shadcn/tabs"
import { Textarea } from "@/components/ui/shadcn/textarea"
import { cn } from "@/lib/cn"
import type { GlossaryRow, GlossaryColumn } from "@/lib/glossary/csv"
import type { GlossaryEditOperation } from "@/lib/glossary/export"
import {
  LANGUAGE_CODES,
  LANGUAGE_DISPLAY,
  LOCALE_TO_COLUMN,
  isGlossaryLocale,
  type GlossaryLocale,
} from "@/lib/glossary/locales"
import type { GlossaryDanglingRef } from "@/lib/glossary/rows"

type GlossaryEditOperationKind = GlossaryEditOperation["kind"]

interface GlossaryEditCardProps {
  operation: GlossaryEditOperation
  locale: string
  onChange: (updated: { slug: string; after: GlossaryRow }) => void
  onRemove: (slug: string) => void
  onMarkDelete: (slug: string) => void
  danglingRefs?: ReadonlyArray<GlossaryDanglingRef>
}

interface EnglishFieldDef {
  column: GlossaryColumn
  label: string
  multiline?: boolean
}

const ENGLISH_FIELDS: ReadonlyArray<EnglishFieldDef> = [
  { column: "Full Form (English)", label: "Full Form (English)" },
  { column: "Short Form", label: "Short Form" },
  { column: "Regex", label: "Regex" },
  { column: "Category", label: "Category" },
  { column: "Description", label: "Description", multiline: true },
  { column: "Related", label: "Related" },
]

type TabValue = "active" | "english" | "other"

const EMPTY_DANGLING_REFS: ReadonlyArray<GlossaryDanglingRef> = []

function getOperationBadge(kind: GlossaryEditOperationKind) {
  if (kind === "add") {
    return { label: "New Term", variant: "success" as const }
  }
  if (kind === "delete") {
    return { label: "Deleted", variant: "destructive" as const }
  }
  return { label: "Edit", variant: "secondary" as const }
}

function GlossaryEditCardHeader({
  headerTerm,
  isDelete,
  kind,
  onMarkDelete,
  onRemove,
}: {
  headerTerm: string
  isDelete: boolean
  kind: GlossaryEditOperationKind
  onMarkDelete: () => void
  onRemove: () => void
}) {
  const badge = getOperationBadge(kind)

  return (
    <CardHeader className="border-border/40 flex flex-row items-center justify-between gap-3 border-b p-0 pb-3">
      <div className="flex min-w-0 items-center gap-2.5">
        <Badge variant={badge.variant} className="text-[10px]">
          {badge.label}
        </Badge>
        <CardTitle
          className={cn(
            "text-sm font-semibold truncate",
            isDelete && "line-through text-red-700 dark:text-red-400",
          )}
          title={headerTerm}>
          {headerTerm}
        </CardTitle>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onRemove}
          aria-label={kind === "edit" ? "Revert change" : "Remove term edit"}>
          <RotateCcw aria-hidden="true" />
        </Button>
        {kind === "edit" && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onMarkDelete}
            aria-label="Mark for deletion"
            className="hover:bg-destructive/10 hover:text-destructive">
            <Trash2 aria-hidden="true" />
          </Button>
        )}
      </div>
    </CardHeader>
  )
}

interface GlossaryEditCardBodyProps {
  activeLocale: GlossaryLocale | null
  danglingRefs: ReadonlyArray<GlossaryDanglingRef>
  englishMissing: boolean
  isDelete: boolean
  onTabChange: (value: TabValue) => void
  onUpdateField: (column: GlossaryColumn, value: string) => void
  operation: GlossaryEditOperation
  otherLanguageCodes: GlossaryLocale[]
  row: GlossaryRow | null
  tab: TabValue
  tabOptions: Array<{ value: TabValue; label: string }>
}

function GlossaryEditCardBody({
  activeLocale,
  danglingRefs,
  englishMissing,
  isDelete,
  onTabChange,
  onUpdateField,
  operation,
  otherLanguageCodes,
  row,
  tab,
  tabOptions,
}: GlossaryEditCardBodyProps) {
  if (isDelete) {
    return (
      <CardContent className="p-0 pt-3">
        <DeleteSummary before={operation.before ?? null} danglingRefs={danglingRefs} />
      </CardContent>
    )
  }

  return (
    <CardContent className="p-0 pt-3">
      {row ? (
        <Tabs
          value={tab}
          onValueChange={(value) => {
            if (value) onTabChange(value as TabValue)
          }}
          className="w-full">
          <TabsList className="mb-3 h-8 self-start p-0.5">
            {tabOptions.map((option) => (
              <TabsTrigger key={option.value} value={option.value} className="h-7 px-3 text-xs">
                {option.label}
              </TabsTrigger>
            ))}
          </TabsList>

          {activeLocale && (
            <TabsContent value="active" className="mt-0 space-y-3">
              <LanguageFields row={row} code={activeLocale} onChange={onUpdateField} />
            </TabsContent>
          )}

          <TabsContent value="english" className="mt-0 space-y-3">
            <EnglishFields row={row} onChange={onUpdateField} missing={englishMissing} />
          </TabsContent>

          <TabsContent value="other" className="mt-0 space-y-3">
            <OtherLanguagesFields row={row} codes={otherLanguageCodes} onChange={onUpdateField} />
          </TabsContent>
        </Tabs>
      ) : null}
    </CardContent>
  )
}

export function GlossaryEditCard({
  operation,
  locale,
  onChange,
  onMarkDelete,
  onRemove,
  danglingRefs = EMPTY_DANGLING_REFS,
}: GlossaryEditCardProps) {
  const isDelete = operation.kind === "delete"
  const row = operation.after ?? operation.before ?? null

  const activeLocale: GlossaryLocale | null = isGlossaryLocale(locale) ? locale : null

  const [tab, setTab] = React.useState<TabValue>(activeLocale ? "active" : "english")

  const updateField = React.useCallback(
    (column: GlossaryColumn, value: string) => {
      if (row) onChange({ slug: operation.slug, after: { ...row, [column]: value } })
    },
    [onChange, operation.slug, row],
  )

  const handleRemove = React.useCallback(() => {
    onRemove(operation.slug)
  }, [onRemove, operation.slug])

  const handleMarkDelete = React.useCallback(() => {
    onMarkDelete(operation.slug)
  }, [onMarkDelete, operation.slug])

  const headerTerm = isDelete
    ? (operation.before?.["Full Form (English)"] ?? operation.slug)
    : row?.["Full Form (English)"]?.trim()
      ? row["Full Form (English)"]
      : operation.slug

  const englishMissing = !isDelete && !row?.["Full Form (English)"]?.trim()

  const otherLanguageCodes = React.useMemo(
    () => LANGUAGE_CODES.filter((code) => code !== activeLocale),
    [activeLocale],
  )

  const tabOptions = React.useMemo(() => {
    const options: { value: TabValue; label: string }[] = []
    if (activeLocale) {
      options.push({
        value: "active",
        label: LANGUAGE_DISPLAY[activeLocale],
      })
    }
    options.push({ value: "english", label: "English" })
    options.push({ value: "other", label: "Other Languages" })
    return options
  }, [activeLocale])

  return (
    <Card
      className={cn(
        "sm:p-4",
        isDelete && "border-destructive/30 bg-destructive/5 text-destructive",
      )}>
      <GlossaryEditCardHeader
        headerTerm={headerTerm}
        isDelete={isDelete}
        kind={operation.kind}
        onMarkDelete={handleMarkDelete}
        onRemove={handleRemove}
      />
      <GlossaryEditCardBody
        activeLocale={activeLocale}
        danglingRefs={danglingRefs}
        englishMissing={englishMissing}
        isDelete={isDelete}
        onTabChange={setTab}
        onUpdateField={updateField}
        operation={operation}
        otherLanguageCodes={otherLanguageCodes}
        row={row}
        tab={tab}
        tabOptions={tabOptions}
      />
    </Card>
  )
}

function DeleteSummary({
  before,
  danglingRefs,
}: {
  before: GlossaryRow | null
  danglingRefs: ReadonlyArray<GlossaryDanglingRef>
}) {
  const summaryRows = before
    ? (
        [
          ["Short Form", before["Short Form"]],
          ["Category", before.Category],
          ["Regex", before.Regex],
          ["Description", before.Description],
          ["Related", before.Related],
        ] as const
      ).filter(([, value]) => value && value.trim().length > 0)
    : []

  return (
    <div className="flex flex-col gap-3">
      {summaryRows.length > 0 && (
        <dl className="text-muted-foreground grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1.5 text-xs">
          {summaryRows.map(([label, value]) => (
            <React.Fragment key={label}>
              <dt className="text-foreground font-medium">{label}:</dt>
              <dd className="break-words line-through">{value}</dd>
            </React.Fragment>
          ))}
        </dl>
      )}

      {danglingRefs.length > 0 && (
        <div className="rounded-none border border-amber-500/30 bg-amber-500/10 p-3 text-xs">
          <div className="mb-1 flex items-center gap-1.5 font-semibold text-amber-800 dark:text-amber-300">
            <TriangleAlert aria-hidden="true" className="size-3.5 shrink-0" />
            <span>Dangling References Warning</span>
          </div>
          <p className="leading-relaxed text-amber-900/90 dark:text-amber-200/90">
            Removing this term will orphan references in:{" "}
            <span className="font-medium">
              {danglingRefs.map((ref) => ref.fullFormEn || ref.slug).join(", ")}
            </span>
          </p>
        </div>
      )}
    </div>
  )
}

interface EnglishFieldItemProps {
  field: EnglishFieldDef
  row: GlossaryRow
  onChange: (column: GlossaryColumn, value: string) => void
  missing: boolean
}

function EnglishFieldItem({ field, row, onChange, missing }: EnglishFieldItemProps) {
  const isEnglishTerm = field.column === "Full Form (English)"
  const fieldError = isEnglishTerm && missing

  const handleValueChange = React.useCallback(
    (value: string) => {
      onChange(field.column, value)
    },
    [onChange, field.column],
  )

  return (
    <Field
      column={field.column}
      label={field.label}
      required={isEnglishTerm}
      value={row[field.column] || ""}
      multiline={field.multiline}
      error={fieldError}
      onValueChange={handleValueChange}
      errorMessage={fieldError ? "English term is required." : undefined}
    />
  )
}

function EnglishFields({
  row,
  onChange,
  missing,
}: {
  row: GlossaryRow
  onChange: (column: GlossaryColumn, value: string) => void
  missing: boolean
}) {
  return (
    <div className="flex flex-col gap-3">
      {ENGLISH_FIELDS.map((field) => (
        <EnglishFieldItem
          key={field.column}
          field={field}
          row={row}
          onChange={onChange}
          missing={missing}
        />
      ))}
    </div>
  )
}

interface LanguagePairFieldsProps {
  row: GlossaryRow
  code: GlossaryLocale
  onChange: (column: GlossaryColumn, value: string) => void
}

function LanguageFields({
  row,
  code,
  onChange,
  className,
}: LanguagePairFieldsProps & { className?: string }) {
  const { termColumn, descColumn } = LOCALE_TO_COLUMN[code]
  const display = LANGUAGE_DISPLAY[code]
  const termCol = termColumn as GlossaryColumn
  const descCol = descColumn as GlossaryColumn

  const handleTermChange = React.useCallback(
    (value: string) => onChange(termCol, value),
    [onChange, termCol],
  )
  const handleDescChange = React.useCallback(
    (value: string) => onChange(descCol, value),
    [onChange, descCol],
  )

  return (
    <div className={cn("flex flex-col gap-3", className)}>
      <Field
        column={termCol}
        label={display}
        value={row[termCol] || ""}
        onValueChange={handleTermChange}
      />
      <Field
        column={descCol}
        label={`Description (${display})`}
        value={row[descCol] || ""}
        multiline
        onValueChange={handleDescChange}
      />
    </div>
  )
}

function OtherLanguagesFields({
  row,
  codes,
  onChange,
}: {
  row: GlossaryRow
  codes: GlossaryLocale[]
  onChange: (column: GlossaryColumn, value: string) => void
}) {
  return (
    <Collapsible className="border-border bg-overlay/30 group border">
      <CollapsibleTrigger
        render={
          <button
            type="button"
            aria-label={`Show ${codes.length} other language ${codes.length === 1 ? "pair" : "pairs"}`}
            className="text-muted-foreground hover:text-foreground flex w-full cursor-pointer items-center gap-1 px-3.5 py-2 text-left text-xs font-medium transition-colors"
          />
        }>
        <span>
          Show {codes.length} other language {codes.length === 1 ? "pair" : "pairs"}
        </span>
        <span
          aria-hidden="true"
          className="inline-flex transition-transform group-data-open:rotate-180 motion-reduce:transition-none">
          <ChevronDown aria-hidden="true" className="size-3.5 shrink-0" />
        </span>
      </CollapsibleTrigger>
      <CollapsiblePanel className="flex flex-col gap-4 p-3.5 pt-1">
        {codes.map((code) => (
          <LanguageFields
            key={code}
            row={row}
            code={code}
            onChange={onChange}
            className="border-border border-l-2 pl-3"
          />
        ))}
      </CollapsiblePanel>
    </Collapsible>
  )
}

interface FieldProps {
  column: GlossaryColumn
  label: string
  value: string
  multiline?: boolean
  required?: boolean
  error?: boolean
  errorMessage?: string
  onValueChange: (value: string) => void
}

function Field({
  column,
  label,
  value,
  multiline,
  required,
  error,
  errorMessage,
  onValueChange,
}: FieldProps) {
  const id = React.useId()
  const fieldId = `glossary-field-${column.replaceAll(/[^a-z0-9]/gi, "-").toLowerCase()}-${id}`

  const handleChange = React.useCallback(
    (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      onValueChange(event.target.value)
    },
    [onValueChange],
  )

  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={fieldId} className="text-foreground text-xs font-medium">
        {label}
        {required && <span className="ml-1 text-red-500">*</span>}
      </Label>
      {multiline ? (
        <Textarea
          id={fieldId}
          value={value}
          aria-invalid={error || undefined}
          aria-describedby={error && errorMessage ? `${fieldId}-error` : undefined}
          className="leading-relaxed"
          onChange={handleChange}
          rows={3}
        />
      ) : (
        <Input
          id={fieldId}
          value={value}
          aria-invalid={error || undefined}
          aria-describedby={error && errorMessage ? `${fieldId}-error` : undefined}
          onChange={handleChange}
        />
      )}
      {error && errorMessage && (
        <p id={`${fieldId}-error`} className="text-destructive text-xs">
          {errorMessage}
        </p>
      )}
    </div>
  )
}
