"use client"

import { FileInput, FileInputDropzone, FileInputTrigger } from "@ui-sdk/react/file-input"
import { ScrollArea, ScrollAreaViewport } from "@ui-sdk/react/scroll-area"
import { ChevronRight, Download, FolderOpen, LoaderCircle, Play } from "lucide-react"
import { useTranslations } from "next-intl"
import { useCallback, useEffect, useId, useState, useSyncExternalStore } from "react"

import { PlaygroundReport } from "@/components/microtiming/playground-report"
import { PlaygroundResult } from "@/components/microtiming/playground-result"
import { Button } from "@/components/ui/shadcn/button"
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/shadcn/card"
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from "@/components/ui/shadcn/collapsible"
import { PlaygroundSession, type PlaygroundState } from "@/lib/microtiming/playground"

type Schematic = NonNullable<PlaygroundState["input"]>
type DiscoveryData = NonNullable<Schematic["init"]>

function downloadSidecar({ name, sidecar }: Schematic) {
  const link = document.createElement("a")
  const url = URL.createObjectURL(new Blob([sidecar], { type: "application/json" }))
  link.href = url
  link.download = name.replace(/\.litematic$/i, ".interaction.json")
  try {
    link.click()
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 0)
  }
}

function FilePicker({ onFiles }: { onFiles: (files: readonly File[]) => void }) {
  const t = useTranslations("MicrotimingPlayground")
  const description = useId()

  return (
    <FileInput multiple value={[]} announcement={() => null} onValueChange={onFiles}>
      <FileInputDropzone className="border-border-control bg-card data-dragging:border-info data-dragging:bg-info/10 flex flex-col items-center gap-4 border border-dashed p-6 text-center sm:p-8">
        <div id={description} className="space-y-1 wrap-anywhere">
          <p className="type-body">{t("drop")}</p>
          <p className="type-ui text-muted-foreground">{t("limits")}</p>
        </div>
        <FileInputTrigger render={<Button variant="outline" aria-describedby={description} />}>
          <FolderOpen aria-hidden="true" />
          {t("choose")}
        </FileInputTrigger>
      </FileInputDropzone>
    </FileInput>
  )
}

function Discovery({ init }: { init: DiscoveryData }) {
  const t = useTranslations("MicrotimingPlayground")
  const { actions, skipped } = init

  return (
    <Collapsible className="group border-y">
      <CollapsibleTrigger className="type-ui focus-ring hover:bg-accent/25 flex min-h-11 w-full cursor-pointer items-center gap-2 py-2 text-start">
        <ChevronRight aria-hidden="true" className="size-4 shrink-0 group-data-open:rotate-90" />
        <span className="flex flex-wrap gap-x-5 gap-y-1">
          <span>
            {t("actions")} ({actions.length})
          </span>
          <span>
            {t("skipped")} ({skipped.length})
          </span>
        </span>
      </CollapsibleTrigger>
      <CollapsiblePanel>
        <DiscoveryList init={init} />
      </CollapsiblePanel>
    </Collapsible>
  )
}

function DiscoveryList({ init }: { init: DiscoveryData }) {
  const t = useTranslations("MicrotimingPlayground")
  const { actions, skipped } = init
  return (
    <ScrollArea>
      <ScrollAreaViewport
        tabIndex={0}
        aria-label={t("actionList")}
        className="focus-ring max-h-72 overflow-y-auto">
        <ul className="mono-label divide-border divide-y wrap-anywhere">
          {actions.map(({ id, type, at, state }) => (
            <li key={id} className="space-y-1 py-2">
              <p>
                {id} {type} ({at.join(", ")})
              </p>
              <p className="text-muted-foreground">{state}</p>
            </li>
          ))}
          {skipped.map(({ at, state, reason }) => (
            <li key={at.join(",")} className="space-y-1 py-2">
              <p className="text-warning">
                {reason} ({at.join(", ")})
              </p>
              <p className="text-muted-foreground">{state}</p>
            </li>
          ))}
        </ul>
      </ScrollAreaViewport>
    </ScrollArea>
  )
}

function BuildReminder() {
  const t = useTranslations("MicrotimingPlayground")
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), 30_000)
    return () => window.clearTimeout(timer)
  }, [])
  return slow ? <p className="text-warning">{t("slow")}</p> : null
}

function SchematicCard({
  input,
  busy,
  onBuild,
}: {
  input: Schematic
  busy: boolean
  onBuild: () => void
}) {
  const t = useTranslations("MicrotimingPlayground")

  return (
    <Card className="space-y-4">
      <CardHeader>
        <CardTitle className="wrap-anywhere">
          <bdi>{input.name}</bdi>
        </CardTitle>
        <CardDescription>{input.init ? t("generated") : t("custom")}</CardDescription>
      </CardHeader>
      {input.init?.actions.length === 0 && (
        <p className="type-ui text-muted-foreground">{t("noActions")}</p>
      )}
      {input.init && (input.init.actions.length > 0 || input.init.skipped.length > 0) && (
        <Discovery init={input.init} />
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button disabled={busy} onClick={onBuild}>
          <Play aria-hidden="true" />
          {t("build")}
        </Button>
        <Button
          variant="outline"
          className="max-w-full wrap-anywhere whitespace-normal"
          onClick={() => downloadSidecar(input)}>
          <Download aria-hidden="true" />
          {t("download")}
        </Button>
      </div>
    </Card>
  )
}

function BuildProgress({
  phase,
  onCancel,
}: {
  phase: "loading" | "building"
  onCancel: () => void
}) {
  const t = useTranslations("MicrotimingPlayground")

  return (
    <>
      <LoaderCircle aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" />
      <div className="min-w-0 flex-1">
        <p>{phase === "loading" ? t("loading") : t("building")}</p>
        {phase === "building" && <BuildReminder />}
      </div>
      <Button variant="outline" onClick={onCancel}>
        {t("cancel")}
      </Button>
    </>
  )
}

export function Playground() {
  const t = useTranslations("MicrotimingPlayground")
  const [session] = useState(() => new PlaygroundSession())
  const [cancelled, setCancelled] = useState(false)
  const subscribe = useCallback((listener: () => void) => session.subscribe(listener), [session])
  const { phase, input, output, problem } = useSyncExternalStore(
    subscribe,
    session.getSnapshot,
    session.getSnapshot,
  )
  useEffect(() => () => session.cancel(), [session])

  const busyPhase = phase === "loading" || phase === "building" ? phase : null

  return (
    <div className="min-w-0 space-y-6" data-clarity-mask="true">
      <output className="sr-only">
        {input &&
          !problem &&
          !cancelled &&
          (phase === "ready" || phase === "built") &&
          t(phase, { name: input.name })}
      </output>
      <FilePicker
        onFiles={(files) => {
          setCancelled(false)
          void session.load(files)
        }}
      />
      {input && (
        <SchematicCard
          input={input}
          busy={busyPhase !== null}
          onBuild={() => {
            setCancelled(false)
            void session.build()
          }}
        />
      )}
      <div className="type-ui flex flex-wrap items-center gap-3 empty:hidden" aria-live="polite">
        {busyPhase && (
          <BuildProgress
            phase={busyPhase}
            onCancel={() => {
              setCancelled(true)
              session.cancel()
            }}
          />
        )}
      </div>
      {problem && <PlaygroundReport problem={problem} />}
      {phase === "built" && input && output && (
        <PlaygroundResult name={input.name} output={output} />
      )}
    </div>
  )
}
