"use client"

import type { Config } from "@gtmc/microtiming/edit"
import type { Pos } from "@gtmc/microtiming/wire"
import { FileInputTrigger } from "@ui-sdk/react/file-input"
import {
  CircleAlert,
  Download,
  FolderOpen,
  LoaderCircle,
  Pencil,
  Play,
  Plus,
  Redo2,
  Undo2,
} from "lucide-react"
import { useTranslations } from "next-intl"
import dynamic from "next/dynamic"
import {
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
} from "react"

import type { StagePick } from "@/components/microtiming/editor-stage"
import { ActionsPanel } from "@/components/microtiming/editor/actions-panel"
import { BotsPanel } from "@/components/microtiming/editor/bots-panel"
import type { PanelProps } from "@/components/microtiming/editor/panel"
import { Problems, useReasonText } from "@/components/microtiming/editor/problems"
import { RangePanel, useRangeForm } from "@/components/microtiming/editor/range-panel"
import { RulesPanel } from "@/components/microtiming/editor/rules-panel"
import { RunPanel } from "@/components/microtiming/editor/run-panel"
import { type Forms, useForms } from "@/components/microtiming/editor/use-forms"
import type { PickInPicture, PickMode } from "@/components/microtiming/editor/use-pick"
import { PlaygroundReport } from "@/components/microtiming/playground-report"
import { PlaygroundResult } from "@/components/microtiming/playground-result"
import { IconButton } from "@/components/ui/icon-button"
import { Button } from "@/components/ui/shadcn/button"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/shadcn/tabs"
import { actionOn, clickableAt, type Panel } from "@/lib/microtiming/editor-config"
import {
  historyKey,
  needsAction,
  placeInFile,
  placeProblem,
  problemsOf,
  stageMarks,
  stateAt,
  withPlaces,
} from "@/lib/microtiming/editor-page"
import type { PlaygroundDocument, PlaygroundSession } from "@/lib/microtiming/playground"

const EditorStage = dynamic(() => import("@/components/microtiming/editor-stage"), {
  ssr: false,
  loading: () => <div className="bg-card aspect-[4/3] w-full border" />,
})
const PlaygroundLive = dynamic(() => import("@/components/microtiming/playground-live"), {
  ssr: false,
})

const TABS = ["actions", "run", "rules", "range", "bots"] as const satisfies readonly Panel[]
/** Stands in for a file that cannot be read. */
const NO_CONFIG: Config = {}

function downloadSidecar({ name, text }: PlaygroundDocument) {
  const link = document.createElement("a")
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }))
  link.href = url
  link.download = name.replace(/\.litematic$/i, ".interaction.json")
  try {
    link.click()
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 0)
  }
}

export interface EditorProps {
  session: PlaygroundSession
  file: PlaygroundDocument
  /** Progress and problems of loading another file. */
  notice: ReactNode
  onRun: () => void
  onCancelRun: () => void
}

/** Edits one schematic's interaction file and plays the result. Keyed by the document. */
export function Editor({ session, file, notice, onRun, onCancelRun }: EditorProps) {
  const t = useTranslations("MicrotimingPlayground.editor")
  const reasonText = useReasonText()
  const root = useRef<HTMLDivElement>(null)
  const [tab, setTab] = useState<Panel>("actions")
  /** The form that asked for the hits in the picture. */
  const [picker, setPicker] = useState<{ mode: PickMode; done: (hit: StagePick) => void }>()
  /** The panel whose failing field takes the focus. A new object each time. */
  const [goal, setGoal] = useState<{ panel: Panel }>()

  const { config, preview } = file
  const { selected, select, block, declared } = useSelection(file)
  const forms = useForms(config)
  const openForm = forms.form
  /** Only a form in view takes hits. Behind another tab it waits until the reader comes back. */
  const activePicker = openForm?.panel === tab ? picker : undefined
  const edit = useCallback<PanelProps["edit"]>((change) => session.edit(change), [session])
  const rangeForm = useRangeForm(config, edit)
  const { shown, ready, show, run } = useResultView({ session, file, onRun }, root)
  const marks = useMemo(() => stageMarks(config, preview.actions), [config, preview])
  const botMarks = useMemo(
    () =>
      openForm?.panel === "bots" && config
        ? withPlaces(marks.bots, config, { id: openForm.id, at: openForm.places })
        : marks.bots,
    [marks, openForm, config],
  )
  // Without a config the parse problem takes the place of the panels.
  const problems = problemsOf(config ? file : { ...file, check: { status: "valid" } }).map(
    (problem) => placeProblem(problem, config ?? NO_CONFIG, TABS),
  )
  /** The range being typed, drawn instead of the one in the file. */
  const draft = tab === "range" ? rangeForm.draft : null
  const discover = () => void session.discover()
  const pickInPicture = useCallback<PickInPicture>((mode, done) => {
    const next = { mode, done }
    setPicker(next)
    return () => setPicker((current) => (current === next ? undefined : current))
  }, [])

  /** Sends a hit in the picture to the form that asked for it, or else selects the block. */
  function onPick(hit: StagePick) {
    if (activePicker?.mode !== "block") select(hit.at)
    activePicker?.done(hit)
  }
  function goTo(panel: Panel) {
    show(null)
    setTab(panel)
    setGoal({ panel })
  }
  function selectBlock(at: Pos) {
    show(null)
    select(at)
  }

  // Moves the focus to the failing field of the goal's panel, or to the panel.
  useEffect(() => {
    if (!goal) return
    // The tab shows its panel after this commit.
    const frame = requestAnimationFrame(() => {
      const panel = root.current?.querySelector<HTMLElement>(`[data-panel="${goal.panel}"]`)
      const field = panel?.querySelector<HTMLElement>(
        '[aria-invalid="true"], [data-failing] [data-edit]',
      )
      ;(field ?? panel)?.focus()
    })
    return () => cancelAnimationFrame(frame)
  }, [goal])

  // Undo and redo from the keyboard, outside text fields and dialogs.
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    const step = historyKey(event)
    if (!step || shown || event.defaultPrevented) return
    const { target } = event
    if (
      target instanceof Element &&
      target.closest('input, textarea, select, [contenteditable], [data-slot="dialog-content"]')
    ) {
      return
    }
    event.preventDefault()
    session[step]()
  })
  useEffect(() => {
    const listen = (event: KeyboardEvent) => onKeyDown(event)
    window.addEventListener("keydown", listen)
    return () => window.removeEventListener("keydown", listen)
  }, [])

  const panelProps = (panel: Panel) => {
    const problem = problems.find((placed) => placed.kind === "field" && placed.panel === panel)
    return {
      edit,
      invalid:
        problem?.kind === "field"
          ? { pointer: problem.pointer, message: reasonText(problem.reason) }
          : undefined,
    }
  }

  return (
    <div ref={root} className="min-w-0 space-y-4">
      <Toolbar
        file={file}
        playing={shown !== null}
        onUndo={() => session.undo()}
        onRedo={() => session.redo()}
        onShow={() => show(shown ? null : (file.result?.key ?? null))}
        onRun={() => void run()}
        onCancelRun={onCancelRun}
      />
      {notice}
      {ready !== null ? (
        <div className="border-info/40 bg-info/10 type-ui flex flex-wrap items-center gap-3 border p-3">
          <output className="min-w-0 flex-1">{t("page.resultReady")}</output>
          <Button size="sm" className="min-h-11" onClick={() => show(ready)}>
            {t("page.showResult")}
          </Button>
        </div>
      ) : null}
      <Problems problems={problems} onGoTo={goTo} onSelectBlock={selectBlock} />

      {shown ? (
        <div className="space-y-4">
          {file.outdated ? (
            <p className="border-warning/40 bg-warning/10 type-ui border p-3">
              {t("page.outdated")}
            </p>
          ) : null}
          {shown.kind === "live" ? (
            <PlaygroundLive key={shown.key} source={shown.source} />
          ) : (
            <PlaygroundResult key={shown.key} name={shown.key} output={shown.output} />
          )}
        </div>
      ) : null}

      {/* The panels stay mounted behind the player and other tabs, so an open form keeps its text. */}
      <div
        className={shown ? "hidden" : "grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_24rem]"}>
        <div className="min-w-0 space-y-3 lg:sticky lg:top-[calc(var(--site-header-height)+1rem)]">
          {shown ? null : (
            <div className="mx-auto w-full lg:max-w-[calc((var(--site-viewport)-8rem)*4/3)]">
              <EditorStage
                sourceKey={file.key}
                preview={preview}
                actions={marks.actions}
                bots={botMarks}
                bounds={draft ?? marks.bounds}
                selected={selected}
                pick={activePicker?.mode ?? "action"}
                onPick={onPick}
              />
            </div>
          )}
          <SelectedBlock
            cells={preview.cells}
            selected={selected}
            block={block}
            declared={declared}
            forms={config ? forms : null}
            onOpen={() => setTab("actions")}
          />
        </div>
        {config ? (
          <Tabs
            value={tab}
            onValueChange={(next) => {
              const panel = TABS.find((name) => name === next)
              if (panel) setTab(panel)
            }}
            className="min-w-0 gap-4">
            <TabsList className="flex-wrap" aria-label={t("page.settings")}>
              {TABS.map((panel) => (
                <TabsTrigger key={panel} value={panel} className="min-h-11">
                  {t(`${panel}.title`)}
                  {panelProps(panel).invalid ? (
                    <>
                      <CircleAlert aria-hidden />
                      <span className="sr-only">{t("page.hasProblem")}</span>
                    </>
                  ) : null}
                </TabsTrigger>
              ))}
            </TabsList>
            <TabsContent value="actions" keepMounted data-panel="actions">
              <ActionsPanel
                {...panelProps("actions")}
                config={config}
                blocks={preview.actions}
                active={declared}
                forms={forms}
                pickInPicture={pickInPicture}
                discovery={file.discovery}
                onDiscover={discover}
                onSelect={select}
              />
            </TabsContent>
            <TabsContent value="run" keepMounted data-panel="run">
              <RunPanel {...panelProps("run")} config={config} />
            </TabsContent>
            <TabsContent value="rules" keepMounted data-panel="rules">
              <RulesPanel {...panelProps("rules")} config={config} />
            </TabsContent>
            <TabsContent value="range" keepMounted data-panel="range">
              <RangePanel
                {...panelProps("range")}
                config={config}
                whole={preview.bounds}
                form={rangeForm}
                discovery={file.discovery}
                onDiscover={discover}
                onSelect={select}
              />
            </TabsContent>
            <TabsContent value="bots" keepMounted data-panel="bots">
              <BotsPanel
                {...panelProps("bots")}
                config={config}
                cells={preview.cells}
                forms={forms}
                pickInPicture={pickInPicture}
                onSelect={select}
              />
            </TabsContent>
          </Tabs>
        ) : (
          <UnreadableFile file={file} onWriteNew={() => session.writeBlank()} />
        )}
      </div>
    </div>
  )
}

/** The block selected in the picture and the name of the action declared on it. */
function useSelection({ config, preview }: PlaygroundDocument) {
  const [selected, select] = useState<Pos | null>(null)
  const block = selected ? clickableAt(preview.actions, selected) : undefined
  const declared = config && block ? actionOn(config, block) : undefined
  return { selected, select, block, declared }
}

/** Whether the reader is in the middle of something that leaving the editor would interrupt. */
function isTyping(root: HTMLElement | null) {
  const active = document.activeElement
  return (
    (root?.contains(active) && active?.matches("input, textarea")) ||
    root?.querySelector("[data-unapplied]") != null ||
    document.querySelector('[data-slot="dialog-content"]') !== null
  )
}

/** Which result is on screen, which one waits to be looked at, and the run that makes one. */
function useResultView(
  { session, file, onRun }: Pick<EditorProps, "session" | "file" | "onRun">,
  root: RefObject<HTMLElement | null>,
) {
  /** The result on screen. Null while editing. */
  const [playing, setPlaying] = useState<string | null>(null)
  /** A result that arrived while a form was open. */
  const [offered, setOffered] = useState<string | null>(null)

  const { result } = file
  const shown = result && result.key === playing ? result : null
  /** The key of the offered result while it can be shown. */
  const ready = !shown && result && offered === result.key ? result.key : null

  function show(key: string | null) {
    setPlaying(key)
    setOffered(null)
  }
  async function run() {
    onRun()
    await session.run()
    const { document: next } = session.getSnapshot()
    if (next?.key !== file.key || !next.result || next.result.key === result?.key) return
    const { key } = next.result
    const typing = isTyping(root.current)
    setPlaying((current) => (current === null && typing ? null : key))
    setOffered(key)
  }

  return { shown, ready, show, run }
}

function Toolbar({
  file,
  playing,
  onUndo,
  onRedo,
  onShow,
  onRun,
  onCancelRun,
}: {
  file: PlaygroundDocument
  playing: boolean
  onUndo: () => void
  onRedo: () => void
  onShow: () => void
  onRun: () => void
  onCancelRun: () => void
}) {
  const t = useTranslations("MicrotimingPlayground")
  const running = file.run.status === "running"
  const blocked = file.config !== null && needsAction(file.config)
  return (
    <div className="flex flex-wrap items-center gap-2 border-y py-3">
      <h2 className="type-title min-w-0 flex-1 basis-48 wrap-anywhere">
        <bdi>{file.name}</bdi>
      </h2>
      <FileInputTrigger render={<Button variant="outline" size="sm" className="min-h-11" />}>
        <FolderOpen aria-hidden />
        {t("editor.page.openOther")}
      </FileInputTrigger>
      <IconButton
        label={t("editor.page.undo")}
        disabled={playing || !file.canUndo}
        onClick={onUndo}>
        <Undo2 aria-hidden />
      </IconButton>
      <IconButton
        label={t("editor.page.redo")}
        disabled={playing || !file.canRedo}
        onClick={onRedo}>
        <Redo2 aria-hidden />
      </IconButton>
      <IconButton label={t("download")} onClick={() => downloadSidecar(file)}>
        <Download aria-hidden />
      </IconButton>
      {file.result ? (
        <Button variant="outline" size="sm" className="min-h-11" onClick={onShow}>
          {playing ? <Pencil aria-hidden /> : <Play aria-hidden />}
          {t(playing ? "editor.page.backToEditing" : "editor.page.showResult")}
        </Button>
      ) : null}
      <div className="type-ui flex flex-wrap items-center gap-3" aria-live="polite">
        {running ? (
          <Progress label={t("building")} slow onCancel={onCancelRun} />
        ) : (
          <>
            {blocked ? <span>{t("editor.page.needsAction")}</span> : null}
            <Button
              size="sm"
              className="min-h-11"
              disabled={!file.config || blocked}
              onClick={onRun}>
              <Play aria-hidden />
              {t(file.config?.mode === "live" ? "editor.page.start" : "editor.page.generate")}
            </Button>
          </>
        )}
      </div>
    </div>
  )
}

/** A running step with its Cancel button. `slow` adds a remark when it takes long. */
export function Progress({
  label,
  slow = false,
  onCancel,
}: {
  label: string
  slow?: boolean
  onCancel: () => void
}) {
  const t = useTranslations("MicrotimingPlayground")
  return (
    <>
      <LoaderCircle aria-hidden className="size-4 animate-spin motion-reduce:animate-none" />
      <div className="min-w-0 flex-1">
        <p>{label}</p>
        {slow ? <SlowRemark /> : null}
      </div>
      <Button variant="outline" size="sm" className="min-h-11" onClick={onCancel}>
        {t("cancel")}
      </Button>
    </>
  )
}

function SlowRemark() {
  const t = useTranslations("MicrotimingPlayground")
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), 30_000)
    return () => window.clearTimeout(timer)
  }, [])
  return slow ? <p className="text-warning">{t("slow")}</p> : null
}

/** Names the block selected in the picture and opens the form of its action. */
function SelectedBlock({
  cells,
  selected,
  block,
  declared,
  forms,
  onOpen,
}: {
  cells: PlaygroundDocument["preview"]["cells"]
  selected: Pos | null
  block: PlaygroundDocument["preview"]["actions"][number] | undefined
  declared: string | undefined
  /** Null while the file cannot be edited. */
  forms: Forms | null
  onOpen: () => void
}) {
  const t = useTranslations("MicrotimingPlayground.editor")
  const state = selected ? stateAt(cells, selected) : undefined
  const name = block
    ? t("detection.blockAt", { type: block.type, at: block.at.join(", ") })
    : selected &&
      `${state?.replaceAll(/^minecraft:|\[.*$/g, "") ?? t("page.air")} (${selected.join(", ")})`
  return (
    <div className="flex min-h-11 flex-wrap items-center gap-3">
      <output className="type-ui min-w-0 flex-1 wrap-anywhere">
        {name ? t("page.selected", { name }) : t("page.nothingSelected")}
      </output>
      {block && forms && !forms.form ? (
        <Button
          size="sm"
          className="min-h-11 max-w-full"
          onClick={() => {
            if (declared === undefined) forms.open({ panel: "actions", block })
            else forms.edit("actions", declared)
            onOpen()
          }}>
          {declared === undefined ? <Plus aria-hidden /> : <Pencil aria-hidden />}
          {declared === undefined ? t("actions.add") : t("page.editAction", { name: declared })}
        </Button>
      ) : null}
    </div>
  )
}

/** Takes the place of the panels when the file is not a JSON object. */
function UnreadableFile({
  file,
  onWriteNew,
}: {
  file: PlaygroundDocument
  onWriteNew: () => void
}) {
  const t = useTranslations("MicrotimingPlayground.editor")
  const { check, text } = file
  const problem = check.status === "failed" ? check.problem : null
  const place = problem && placeInFile(text, problem)
  return (
    <section className="min-w-0 space-y-4">
      <h3 className="type-title">{t("page.unreadable")}</h3>
      {problem === "worker" ? <PlaygroundReport problem={problem} /> : null}
      {problem && typeof problem !== "string" ? (
        <div role="alert" className="type-ui text-destructive space-y-1 wrap-anywhere">
          {place ? <p>{t("page.place", { ...place })}</p> : null}
          <p>
            <code className="mono-label">{problem.message}</code>
          </p>
        </div>
      ) : null}
      <p className="type-ui">{t("page.unreadableHelp")}</p>
      <div className="flex flex-wrap gap-2">
        <FileInputTrigger render={<Button size="sm" className="min-h-11" />}>
          <FolderOpen aria-hidden />
          {t("page.openCorrected")}
        </FileInputTrigger>
        <Button variant="outline" size="sm" className="min-h-11" onClick={onWriteNew}>
          {t("page.writeNew")}
        </Button>
      </div>
    </section>
  )
}
