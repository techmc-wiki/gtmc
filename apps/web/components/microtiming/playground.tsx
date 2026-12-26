"use client"

import { FileInput, FileInputDropzone, FileInputTrigger } from "@ui-sdk/react/file-input"
import { FolderOpen } from "lucide-react"
import { useTranslations } from "next-intl"
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react"

import { Editor, Progress } from "@/components/microtiming/editor/editor"
import { ConfirmDialog } from "@/components/microtiming/editor/fields"
import { PlaygroundReport } from "@/components/microtiming/playground-report"
import { Button } from "@/components/ui/shadcn/button"
import { PlaygroundSession } from "@/lib/microtiming/playground"

function EmptyDropzone() {
  const t = useTranslations("MicrotimingPlayground")
  const description = useId()

  return (
    <FileInputDropzone
      pasteTarget="document"
      className="border-border-control bg-card data-dragging:border-info data-dragging:bg-info/10 flex flex-col items-center gap-4 border border-dashed p-6 text-center sm:p-8">
      <div id={description} className="space-y-1 wrap-anywhere">
        <p className="type-body">{t("drop")}</p>
        <p className="type-ui text-muted-foreground">{t("limits")}</p>
      </div>
      <FileInputTrigger render={<Button variant="outline" aria-describedby={description} />}>
        <FolderOpen aria-hidden="true" />
        {t("choose")}
      </FileInputTrigger>
    </FileInputDropzone>
  )
}

export function Playground() {
  const t = useTranslations("MicrotimingPlayground")
  const [session] = useState(() => new PlaygroundSession())
  const [cancelled, setCancelled] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  /** Files that wait for the reader to give up the current edits. */
  const waiting = useRef<readonly File[]>([])
  const [asking, setAsking] = useState(false)
  const {
    loading,
    document: file,
    problem,
  } = useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot)
  useEffect(() => () => session.stop(), [session])

  /** Whether a form holds input that is not in the file yet. */
  const hasDraft = () => root.current?.querySelector("[data-unapplied]") != null
  function ask(files: readonly File[]) {
    waiting.current = files
    setAsking(true)
  }
  async function load(files: readonly File[]) {
    setCancelled(false)
    const hadDraft = hasDraft()
    // The editor stays usable during the load, so the reader may have started something new.
    if (await session.load(files, () => !hadDraft && hasDraft())) ask(files)
  }
  const busy = loading || file?.run.status === "running"
  const notice = (
    <>
      <div className="type-ui flex flex-wrap items-center gap-3 empty:hidden" aria-live="polite">
        {loading ? (
          <Progress
            label={t("loading")}
            onCancel={() => {
              setCancelled(true)
              session.cancelLoad()
            }}
          />
        ) : null}
      </div>
      {problem ? <PlaygroundReport problem={problem} /> : null}
    </>
  )

  return (
    <div ref={root} className="min-w-0 space-y-6" data-clarity-mask="true">
      <output className="sr-only">
        {file &&
          !problem &&
          !cancelled &&
          !busy &&
          t(file.result ? "built" : "ready", { name: file.name })}
      </output>
      <FileInput
        multiple
        value={[]}
        announcement={() => null}
        onValueChange={(files) => {
          if (file?.canUndo || file?.canRedo || hasDraft()) ask(files)
          else void load(files)
        }}>
        {file ? (
          <FileInputDropzone
            pasteTarget="document"
            className="data-dragging:outline-info outline-offset-8 data-dragging:outline-2 data-dragging:outline-dashed">
            <Editor
              key={file.key}
              session={session}
              file={file}
              notice={notice}
              onRun={() => setCancelled(false)}
              onCancelRun={() => {
                setCancelled(true)
                session.cancelRun()
              }}
            />
          </FileInputDropzone>
        ) : (
          <EmptyDropzone />
        )}
      </FileInput>
      {file ? null : notice}
      <ConfirmDialog
        open={asking}
        title={t("editor.page.replaceTitle")}
        confirm={t("editor.page.replace")}
        onConfirm={() => {
          setAsking(false)
          void load(waiting.current)
        }}
        onClose={() => setAsking(false)}>
        <p>{t("editor.page.replaceText")}</p>
      </ConfirmDialog>
    </div>
  )
}
