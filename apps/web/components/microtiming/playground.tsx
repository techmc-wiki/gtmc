"use client"

import { FileInput, FileInputDropzone, FileInputTrigger } from "@ui-sdk/react/file-input"
import { ScrollArea, ScrollAreaViewport } from "@ui-sdk/react/scroll-area"
import { ChevronRight, Download, FolderOpen, LoaderCircle, Play } from "lucide-react"
import { useTranslations } from "next-intl"
import dynamic from "next/dynamic"
import { useEffect, useId, useState, useSyncExternalStore } from "react"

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

const PlaygroundLive = dynamic(() => import("@/components/microtiming/playground-live"), {
  ssr: false,
})

type Schematic = NonNullable<PlaygroundState["input"]>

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

function Discovery({ init }: { init: NonNullable<Schematic["init"]> }) {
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
      </CollapsiblePanel>
    </Collapsible>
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
  live,
  busy,
  onBuild,
}: {
  input: Schematic
  live: boolean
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
        {!live && (
          <Button disabled={busy} onClick={onBuild}>
            <Play aria-hidden="true" />
            {t("build")}
          </Button>
        )}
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

export function Playground() {
  const t = useTranslations("MicrotimingPlayground")
  const [session] = useState(() => new PlaygroundSession())
  const [cancelled, setCancelled] = useState(false)
  const { phase, input, live, output, problem } = useSyncExternalStore(
    session.subscribe,
    session.getSnapshot,
    session.getSnapshot,
  )
  useEffect(() => () => session.cancel(), [session])

  const busy = phase === "loading" || phase === "building"

  return (
    <div className="min-w-0 space-y-6" data-clarity-mask="true">
      <output className="sr-only">
        {input &&
          !problem &&
          !cancelled &&
          !busy &&
          t(phase === "built" ? "built" : "ready", { name: input.name })}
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
          live={phase === "live"}
          busy={busy}
          onBuild={() => {
            setCancelled(false)
            void session.build()
          }}
        />
      )}
      <div className="type-ui flex flex-wrap items-center gap-3 empty:hidden" aria-live="polite">
        {busy && (
          <>
            <LoaderCircle
              aria-hidden="true"
              className="size-4 animate-spin motion-reduce:animate-none"
            />
            <div className="min-w-0 flex-1">
              <p>{t(phase)}</p>
              {phase === "building" && <BuildReminder />}
            </div>
            <Button
              variant="outline"
              onClick={() => {
                setCancelled(true)
                session.cancel()
              }}>
              {t("cancel")}
            </Button>
          </>
        )}
      </div>
      {problem && <PlaygroundReport problem={problem} />}
      {live && <PlaygroundLive source={live} />}
      {phase === "built" && input && output && (
        <PlaygroundResult name={input.name} output={output} />
      )}
    </div>
  )
}
