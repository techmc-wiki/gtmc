"use client"

import type { Config, Mode } from "@gtmc/microtiming/edit"
import { isRecord } from "@gtmc/microtiming/wire"
import { FieldDescription, FieldLegend, FieldSet } from "@ui-sdk/react/field"
import { useTranslations } from "next-intl"
import { useState } from "react"

import {
  attempt,
  ChoiceField,
  ConfirmDialog,
  ERROR_CLASS,
  GroupFault,
  HINT_CLASS,
  LABEL_CLASS,
  NumberField,
  PanelInvalid,
  type PanelProps,
  shown,
  SwitchField,
  useProblemText,
} from "@/components/microtiming/editor/fields"
import { Button } from "@/components/ui/shadcn/button"
import {
  applyMode,
  exploredActions,
  invalidAt,
  lostSettings,
  modeLeftovers,
  NUMBERS,
  type Randomness,
  randomnessOf,
  readWhole,
  runMode,
  sameJson,
  setExplored,
  setRandomness,
  settingAt,
  writeSetting,
} from "@/lib/microtiming/editor-config"

/** Settings with a name of their own. Anything else is listed by its path. */
const NAMED: Record<string, string> = {
  "/nodes": "flow",
  "/explore": "explore",
  "/explore/actions": "exploredActions",
  "/explore/seeds": "seeds",
  "/randomSamples": "samples",
  "/seed": "seed",
}

function LostSettings({ pointers }: { pointers: readonly string[] }) {
  const t = useTranslations("MicrotimingPlayground.editor.run")
  return (
    <ul className="list-disc space-y-1 ps-5">
      {pointers.map((pointer) => (
        <li key={pointer}>
          {Object.hasOwn(NAMED, pointer) ? (
            t(`lost.${NAMED[pointer]}`)
          ) : (
            <code className="mono-label">{pointer}</code>
          )}
        </li>
      ))}
    </ul>
  )
}

/** The fields whose problems a control or notice of the panel already explains. */
function explainedPlaces(
  config: Config,
  mode: Mode | undefined,
  leftovers: string[] | null,
  randomness: Randomness | undefined,
): string[] {
  const places = ["/mode", ...(leftovers?.length === 0 ? ["/defaultRoot"] : (leftovers ?? []))]
  if (mode === "live") places.push("/seed")
  if (mode === "manual") places.push("/randomSamples")
  if (mode === "explore") {
    places.push("/explore/actions")
    if (randomness !== "seeds") places.push("/randomSamples")
    if (randomness !== "samples") places.push("/explore/seeds")
    if (randomness === undefined) places.push("/explore/enumerate")
    if (config.explore !== undefined && !isRecord(config.explore)) places.push("/explore")
  }
  return places
}

export function RunPanel({ config, edit, invalid }: PanelProps) {
  const t = useTranslations("MicrotimingPlayground.editor")
  const problemText = useProblemText()
  const mode = runMode(config)
  const [change, setChange] = useState<{ mode: Mode; lost: string[] }>()
  const [confirming, setConfirming] = useState(false)
  const [refused, setRefused] = useState<string>()

  function switchTo(next: Mode) {
    const problem = attempt(edit, (draft) => applyMode(draft, next))
    setRefused(problemText(problem))
    if (!problem) setConfirming(false)
  }
  function ask(next: Mode) {
    if (next === mode) return
    const lost = lostSettings(config, next)
    if (!lost.length) return switchTo(next)
    setRefused(undefined)
    setChange({ mode: next, lost })
    setConfirming(true)
  }
  function confirm() {
    if (!change) return
    const lost = lostSettings(config, change.mode)
    // The file changed while the question was open, so ask about what goes now.
    if (sameJson(lost, change.lost)) switchTo(change.mode)
    else setChange({ mode: change.mode, lost })
  }

  const modes: Mode[] = ["explore", "live"]
  if (mode === "manual" || (mode === undefined && config.nodes !== undefined)) modes.push("manual")
  const leftovers = modeLeftovers(config)
  const randomness = randomnessOf(config)

  return (
    <section aria-label={t("run.title")} className="space-y-6">
      <PanelInvalid
        invalid={invalid}
        places={explainedPlaces(config, mode, leftovers, randomness)}
      />
      <ChoiceField
        label={t("run.mode")}
        hint={mode && t(`run.modeHints.${mode}`)}
        options={modes.map((value) => ({ value, label: t(`run.modes.${value}`) }))}
        value={mode ?? null}
        placeholder={mode ? undefined : shown(config.mode)}
        error={
          (confirming ? undefined : refused) ??
          (mode ? invalidAt(invalid, "/mode") : t("fault.value", { value: shown(config.mode) }))
        }
        onChange={ask}
      />
      {mode && leftovers ? (
        <div className="border-warning/40 bg-warning/10 type-ui space-y-3 border p-3">
          {leftovers.length ? (
            <>
              <p>{t("run.leftovers")}</p>
              <LostSettings pointers={leftovers} />
            </>
          ) : (
            <p>{t("run.incomplete")}</p>
          )}
          <Button variant="outline" size="sm" className="min-h-11" onClick={() => switchTo(mode)}>
            {leftovers.length ? t("run.removeLeftovers") : t("run.complete")}
          </Button>
        </div>
      ) : null}
      {mode === "explore" ? (
        <ExploreSettings config={config} edit={edit} invalid={invalid} randomness={randomness} />
      ) : null}
      {mode === "manual" ? (
        <NumberField
          label={t("run.samples")}
          hint={t("run.samplesManual")}
          limits={NUMBERS["/randomSamples"]}
          value={config.randomSamples}
          invalid={invalidAt(invalid, "/randomSamples")}
          onCommit={(value) =>
            attempt(edit, (draft) => writeSetting(draft, "/randomSamples", value))
          }
        />
      ) : null}
      {mode === "live" ? (
        <NumberField
          label={t("run.seed")}
          hint={t("run.seedHint")}
          limits={NUMBERS["/seed"]}
          value={config.seed}
          invalid={invalidAt(invalid, "/seed")}
          onCommit={(value) => attempt(edit, (draft) => writeSetting(draft, "/seed", value))}
        />
      ) : null}
      <ConfirmDialog
        open={confirming}
        title={change ? t("run.switchTo", { mode: t(`run.modes.${change.mode}`) }) : ""}
        confirm={t("run.switch")}
        error={refused}
        onConfirm={confirm}
        onClose={() => {
          setConfirming(false)
          setRefused(undefined)
        }}>
        <p>{t("run.removes")}</p>
        <LostSettings pointers={change?.lost ?? []} />
      </ConfirmDialog>
    </section>
  )
}

/** What Automatic tries, and how it treats randomness. */
function ExploreSettings({
  config,
  edit,
  invalid,
  randomness,
}: PanelProps & { randomness: Randomness | undefined }) {
  const t = useTranslations("MicrotimingPlayground.editor")
  const problemText = useProblemText()
  const [refused, setRefused] = useState<string>()
  const broken = config.explore !== undefined && !isRecord(config.explore)
  const list = isRecord(config.explore) ? config.explore.actions : undefined
  const listBroken = list !== undefined && !Array.isArray(list)
  const entries = exploredActions(config)
  const seeds = settingAt(config, "/explore/seeds")

  function chooseRandomness(kind: Randomness) {
    const pointer = kind === "seeds" ? "/explore/seeds" : "/randomSamples"
    // A count the file already has stays, unless the simulator would refuse it.
    const count = readWhole(shown(settingAt(config, pointer) ?? null), NUMBERS[pointer])
    const usual = kind === "seeds" ? 1 : NUMBERS["/randomSamples"].usual
    setRefused(problemText(attempt(edit, (draft) => setRandomness(draft, kind, count ?? usual))))
  }

  if (broken) return <GroupFault path="/explore" value={config.explore} expected="group" />
  return (
    <>
      <FieldSet disabled={listBroken} className="min-w-0">
        <FieldLegend className={LABEL_CLASS}>{t("run.explored")}</FieldLegend>
        <FieldDescription className={`${HINT_CLASS} mt-2`}>
          {entries.length ? t("run.exploredHint") : t("run.noActions")}
        </FieldDescription>
        {listBroken ? (
          <GroupFault path="/explore/actions" value={list} expected="list" />
        ) : (
          entries.map(({ name, declared, explored }) => (
            <SwitchField
              key={shown(name)}
              label={declared ? String(name) : t("run.noSuchAction", { name: shown(name) })}
              value={explored}
              onChange={(on) => attempt(edit, (draft) => setExplored(draft, name, on))}
            />
          ))
        )}
        {entries.length && !listBroken && !entries.some(({ explored }) => explored) ? (
          <p className={ERROR_CLASS}>{t("run.noneExplored")}</p>
        ) : null}
        {listBroken || !invalidAt(invalid, "/explore/actions") ? null : (
          <p className={ERROR_CLASS}>{invalidAt(invalid, "/explore/actions")}</p>
        )}
      </FieldSet>
      <ChoiceField
        label={t("run.randomness")}
        hint={randomness && t(`run.randomnessHints.${randomness}`)}
        options={(["samples", "seeds"] as const).map((value) => ({
          value,
          label: t(`run.randomnessKinds.${value}`),
        }))}
        value={randomness ?? null}
        placeholder={t("run.chooseOne")}
        error={refused ?? (randomness ? undefined : t("run.randomnessConflict"))}
        onChange={chooseRandomness}
      />
      {randomness === "samples" ? (
        <NumberField
          label={t("run.samples")}
          hint={t("run.samplesHint")}
          limits={NUMBERS["/randomSamples"]}
          value={config.randomSamples}
          invalid={invalidAt(invalid, "/randomSamples")}
          onCommit={(value) =>
            attempt(edit, (draft) => writeSetting(draft, "/randomSamples", value))
          }
        />
      ) : null}
      {randomness === "seeds" ? (
        <NumberField
          label={t("run.seeds")}
          limits={NUMBERS["/explore/seeds"]}
          value={seeds}
          invalid={invalidAt(invalid, "/explore/seeds")}
          onCommit={(value) => attempt(edit, (draft) => setRandomness(draft, "seeds", value))}
        />
      ) : null}
    </>
  )
}
