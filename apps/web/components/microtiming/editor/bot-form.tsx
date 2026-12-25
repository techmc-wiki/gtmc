"use client"

import type { Config, EditProblem } from "@gtmc/microtiming/edit"
import type { Pos } from "@gtmc/microtiming/wire"
import { ArrowDown, ArrowUp, X } from "lucide-react"
import { useTranslations } from "next-intl"
import { useEffect, useEffectEvent, useId, useRef, useState } from "react"

import {
  ChoiceField,
  Coordinates,
  ERROR_CLASS,
  FormButtons,
  HINT_CLASS,
  LABEL_CLASS,
  SwitchField,
  TextField,
  useProblemText,
} from "@/components/microtiming/editor/fields"
import { type PickInPicture, usePick } from "@/components/microtiming/editor/use-pick"
import { IconButton } from "@/components/ui/icon-button"
import { Button } from "@/components/ui/shadcn/button"
import {
  BOT_BLOCKS,
  BOT_STAGES,
  type BotCondition,
  type BotFields,
  type BotStage,
  type BotUse,
  DELAY,
  INTERVAL,
  isBlockState,
  isOutside,
  MAX_PLACES,
  propertiesOf,
  type ReadBot,
  readPosition,
  readWhole,
  sameJson,
} from "@/lib/microtiming/editor-config"
import { stateAt } from "@/lib/microtiming/editor-page"
import type { PlaygroundDocument } from "@/lib/microtiming/playground"

type Cells = PlaygroundDocument["preview"]["cells"]
type ListedBlock = keyof typeof BOT_BLOCKS
type BlockChoice = ListedBlock | "other"

const LISTED = Object.keys(BOT_BLOCKS) as ListedBlock[]
const USES = ["continuous", "interval", "once"] as const satisfies readonly BotUse["kind"][]
const NO_TEXT = ["", "", ""]

export interface BotFormProps {
  config: Config
  cells: Cells
  name: string
  fields: ReadBot
  /** The file's bot has faults, which Apply replaces. */
  faulty: boolean
  /** The message about a field of this bot, by its path below the bot. */
  invalidAt: (path: string) => string | undefined
  pickInPicture: PickInPicture
  onSelect: (at: Pos) => void
  /** The places in the form, for the picture. Null when the form goes away. */
  onPlaces: (at: Pos[] | null) => void
  onApply: (name: string, fields: BotFields) => EditProblem | undefined
  onCancel: () => void
}

/** Whether a condition names no property, or a property without a value. */
function isIncomplete({ props }: BotFields["when"][number]): boolean {
  const values = Object.values(props)
  return !values.length || values.includes("")
}

/** A form for one bot. Nothing is written before Apply. */
export function BotForm({
  config,
  cells,
  name: openedName,
  fields: opened,
  faulty,
  invalidAt,
  pickInPicture,
  onSelect,
  onPlaces,
  onApply,
  onCancel,
}: BotFormProps) {
  const t = useTranslations("MicrotimingPlayground.editor")
  const problemText = useProblemText()
  const nameInput = useRef<HTMLInputElement>(null)
  const [name, setName] = useState(openedName)
  const [block, setBlock] = useState(opened.block)
  const [places, setPlaces] = useState(opened.at)
  const [use, setUse] = useState(opened.use?.kind ?? null)
  const [ticks, setTicks] = useState(
    opened.use?.kind === "interval" ? String(opened.use.ticks) : "20",
  )
  const [stage, setStage] = useState(opened.stage)
  const [conditions, setConditions] = useState(opened.when)
  const [delay, setDelay] = useState(opened.delay === null ? "" : String(opened.delay))
  const [refusal, setRefusal] = useState<EditProblem>()
  const [tried, setTried] = useState(false)

  useEffect(() => nameInput.current?.focus(), [])
  const report = useEffectEvent((at: Pos[] | null) => onPlaces(at))
  useEffect(() => {
    report(places)
    return () => report(null)
  }, [places])

  const { picking, missed, clearMissed, toggle, addPlace } = useBotPicking({
    cells,
    pickInPicture,
    places,
    conditions,
    onPlaces: setPlaces,
    onConditions: setConditions,
    onSelect,
  })

  const interval = readWhole(ticks, INTERVAL)
  const wait = readWhole(delay, DELAY)
  const outside = [...places, ...conditions.map(({ at }) => at)].some((at) => isOutside(config, at))
  const incomplete = conditions.some(isIncomplete)
  const nameRefused = refusal !== undefined && "id" in refusal
  const nameError = !nameRefused
    ? undefined
    : refusal.code === "actionExists"
      ? t("bots.exists", { name: refusal.id })
      : problemText(refusal)

  function apply() {
    setTried(true)
    const blockReady = block !== "" && (block === opened.block || isBlockState(block))
    if (!blockReady || !places.length || outside || incomplete) return
    if (!use || !stage || wait === undefined) return
    let frequency: BotUse
    if (use === "interval") {
      if (interval === undefined) return
      frequency = { kind: use, ticks: interval }
    } else frequency = { kind: use }
    const problem = onApply(name, {
      block,
      at: places,
      use: frequency,
      stage,
      when: conditions,
      delay: wait,
    })
    setRefusal(problem)
    if (problem && "id" in problem) nameInput.current?.focus()
  }

  return (
    <form
      noValidate
      data-unapplied
      className="border-border-strong space-y-6 border-s-2 py-2 ps-4"
      onSubmit={(event) => {
        event.preventDefault()
        apply()
      }}>
      {faulty ? <p className="type-ui text-warning">{t("bots.repair")}</p> : null}
      <TextField
        ref={nameInput}
        label={t("actions.name")}
        hint={t("actions.nameHint")}
        value={name}
        error={nameError}
        onChange={(text) => {
          setName(text)
          setRefusal(undefined)
        }}
      />
      <BlockField
        block={block}
        opened={opened.block}
        tried={tried}
        invalid={invalidAt("place/block")}
        onChange={setBlock}
      />
      <Places
        config={config}
        places={places}
        picking={picking === "places"}
        missed={picking === "condition" ? undefined : missed}
        error={
          tried && !places.length
            ? t("bots.noPlace")
            : sameJson(places, opened.at)
              ? invalidAt("place/at")
              : undefined
        }
        onAdd={addPlace}
        onChange={(next) => {
          setPlaces(next)
          clearMissed()
        }}
        onPick={() => toggle("places")}
        onSelect={onSelect}
      />
      <UseField
        use={use}
        opened={opened.use?.kind ?? null}
        ticks={ticks}
        tried={tried}
        invalid={invalidAt("use")}
        onUse={setUse}
        onTicks={setTicks}
      />
      <ChoiceField<BotStage>
        label={t("bots.stage")}
        hint={t("bots.stageHint")}
        options={BOT_STAGES.map((value) => ({ value, label: t(`bots.stages.${value}`) }))}
        value={stage}
        placeholder={t("run.chooseOne")}
        error={
          tried && !stage
            ? t("run.chooseOne")
            : stage === opened.stage
              ? invalidAt("stage")
              : undefined
        }
        onChange={setStage}
      />
      <Conditions
        config={config}
        cells={cells}
        conditions={conditions}
        picking={picking === "condition"}
        missed={picking === "condition" ? missed : undefined}
        tried={tried}
        error={sameJson(conditions, opened.when) ? invalidAt("when") : undefined}
        onChange={setConditions}
        onPick={() => toggle("condition")}
        onSelect={onSelect}
      />
      <TextField
        label={t("bots.delay")}
        hint={`${t("bots.delayHint")} ${t("number.allowed", { ...DELAY })}`}
        value={delay}
        error={
          (tried || delay !== "") && wait === undefined
            ? t("number.allowed", { ...DELAY })
            : wait === opened.delay
              ? invalidAt("delay")
              : undefined
        }
        numeric
        onChange={setDelay}
      />
      {refusal && !nameRefused ? (
        <p role="alert" className={ERROR_CLASS}>
          {problemText(refusal)}
        </p>
      ) : null}
      <FormButtons onCancel={onCancel} />
    </form>
  )
}

/** Picking in the picture for the lists of one bot. Only one list picks at a time. */
function useBotPicking({
  cells,
  pickInPicture,
  places,
  conditions,
  onPlaces,
  onConditions,
  onSelect,
}: {
  cells: Cells
  pickInPicture: PickInPicture
  places: Pos[]
  conditions: BotCondition[]
  onPlaces: (places: Pos[]) => void
  onConditions: (conditions: BotCondition[]) => void
  onSelect: (at: Pos) => void
}) {
  const t = useTranslations("MicrotimingPlayground.editor.bots")
  const [picking, setPicking] = useState<"places" | "condition" | null>(null)
  /** Why the last place or block was not taken. */
  const [missed, setMissed] = useState<string>()

  function addPlace(at: Pos): boolean {
    const full = places.length >= MAX_PLACES
    const known = places.some((place) => sameJson(place, at))
    setMissed(
      full ? t("full", { max: MAX_PLACES }) : known ? t("known", { at: at.join(", ") }) : undefined,
    )
    if (full || known) return false
    onPlaces([...places, at])
    return true
  }
  function addCondition(at: Pos) {
    const properties = Object.entries(propertiesOf(stateAt(cells, at)))
    const position = at.join(", ")
    if (!properties.length) return setMissed(t("noProperties", { at: position }))
    if (conditions.some((condition) => sameJson(condition.at, at))) {
      return setMissed(t("known", { at: position }))
    }
    setMissed(undefined)
    setPicking(null)
    onSelect(at)
    const props = properties.length === 1 ? Object.fromEntries(properties) : {}
    onConditions([...conditions, { at, props }])
  }
  function pick(next: "places" | "condition" | null) {
    setPicking(next)
    setMissed(undefined)
  }
  usePick(
    pickInPicture,
    picking && "block",
    (hit) => {
      if (picking === "places") {
        // A label in the picture stands for a block, not for one of its sides.
        if (hit.kind === "block") addPlace(hit.against)
        return
      }
      const [x, y, z] = hit.at
      addCondition(hit.kind === "action" && hit.half === "upper" ? [x, y + 1, z] : hit.at)
    },
    () => pick(null),
  )

  return {
    picking,
    missed,
    clearMissed: () => setMissed(undefined),
    toggle: (list: "places" | "condition") => pick(picking === list ? null : list),
    addPlace,
  }
}

function BlockField({
  block,
  opened,
  tried,
  invalid,
  onChange,
}: {
  block: string
  /** The block in the file, which `invalid` is about. */
  opened: string
  tried: boolean
  invalid: string | undefined
  onChange: (block: string) => void
}) {
  const t = useTranslations("MicrotimingPlayground.editor.bots")
  const [choice, setChoice] = useState<BlockChoice>(
    () => LISTED.find((id) => BOT_BLOCKS[id] === opened) ?? "other",
  )
  const error =
    block === opened && block !== ""
      ? invalid
      : (tried || block !== "") && !isBlockState(block)
        ? t("stateWrong")
        : undefined

  return (
    <>
      <ChoiceField<BlockChoice>
        label={t("block")}
        options={[
          ...LISTED.map((value) => ({ value, label: t(`blocks.${value}`) })),
          { value: "other", label: t("blocks.other") },
        ]}
        value={choice}
        error={choice === "other" ? undefined : error}
        onChange={(next) => {
          setChoice(next)
          if (next !== "other") onChange(BOT_BLOCKS[next])
        }}
      />
      {choice === "other" ? (
        <TextField
          label={t("state")}
          hint={t("stateHint")}
          value={block}
          error={error}
          onChange={onChange}
        />
      ) : null}
    </>
  )
}

function UseField({
  use,
  opened,
  ticks,
  tried,
  invalid,
  onUse,
  onTicks,
}: {
  use: BotUse["kind"] | null
  /** The choice in the file, which `invalid` is about. */
  opened: BotUse["kind"] | null
  ticks: string
  tried: boolean
  invalid: string | undefined
  onUse: (use: BotUse["kind"]) => void
  onTicks: (ticks: string) => void
}) {
  const t = useTranslations("MicrotimingPlayground.editor")
  const allowed = t("number.allowed", { ...INTERVAL })

  return (
    <>
      <ChoiceField
        label={t("bots.use")}
        hint={use && t(`bots.useHints.${use}`)}
        options={USES.map((value) => ({ value, label: t(`bots.uses.${value}`) }))}
        value={use}
        placeholder={t("run.chooseOne")}
        error={tried && !use ? t("run.chooseOne") : use === opened ? invalid : undefined}
        onChange={onUse}
      />
      {use === "interval" ? (
        <TextField
          label={t("bots.ticks")}
          hint={allowed}
          value={ticks}
          error={readWhole(ticks, INTERVAL) === undefined ? allowed : undefined}
          numeric
          onChange={onTicks}
        />
      ) : null}
    </>
  )
}

/** The button that starts and stops picking, with what the next click does. */
function PickButton({
  picking,
  label,
  instruction,
  missed,
  onClick,
}: {
  picking: boolean
  label: string
  instruction: string
  missed: string | undefined
  onClick: () => void
}) {
  const t = useTranslations("MicrotimingPlayground.editor.actions")
  return (
    <>
      <Button
        variant="outline"
        size="sm"
        className="min-h-11"
        aria-pressed={picking}
        onClick={onClick}>
        {picking ? t("stopChoosing") : label}
      </Button>
      <output className="type-ui block space-y-1 empty:hidden">
        {picking ? <span className="block">{instruction}</span> : null}
        {missed ? <span className="text-warning block">{missed}</span> : null}
      </output>
    </>
  )
}

function Places({
  config,
  places,
  picking,
  missed,
  error,
  onAdd,
  onChange,
  onPick,
  onSelect,
}: {
  config: Config
  places: Pos[]
  picking: boolean
  missed: string | undefined
  error: string | undefined
  /** Whether the place was taken. */
  onAdd: (at: Pos) => boolean
  onChange: (places: Pos[]) => void
  onPick: () => void
  onSelect: (at: Pos) => void
}) {
  const t = useTranslations("MicrotimingPlayground.editor.bots")
  const errorId = useId()
  const group = useRef<HTMLFieldSetElement>(null)
  const [texts, setTexts] = useState(NO_TEXT)
  const [tried, setTried] = useState(false)
  const typed = readPosition(texts)

  function move(index: number, by: number) {
    const next = [...places]
    const [place] = next.splice(index, 1)
    next.splice(index + by, 0, place!)
    onChange(next)
  }
  function addTyped() {
    setTried(!typed)
    if (typed && onAdd(typed)) setTexts(NO_TEXT)
  }

  return (
    <fieldset
      ref={group}
      tabIndex={-1}
      aria-describedby={error ? errorId : undefined}
      className="focus-ring min-w-0 space-y-3">
      <legend className={LABEL_CLASS}>{t("places")}</legend>
      <p className={`${HINT_CLASS} pt-2`}>{t("placesHint")}</p>
      {places.length ? (
        <ol className="divide-border max-h-80 divide-y overflow-y-auto border-y">
          {places.map((at, index) => {
            const position = at.join(", ")
            return (
              // A file may list a place twice, so its position alone is no key.
              <li
                key={`${position} ${places.slice(0, index).filter((p) => sameJson(p, at)).length}`}>
                <div className="flex items-center">
                  <button
                    type="button"
                    className="focus-ring type-ui hover:bg-accent/25 min-h-11 min-w-0 flex-1 px-2 text-start"
                    onClick={() => onSelect(at)}>
                    {index + 1}. ({position})
                  </button>
                  <IconButton
                    label={t("up", { at: position })}
                    disabled={index === 0}
                    onClick={() => move(index, -1)}>
                    <ArrowUp aria-hidden />
                  </IconButton>
                  <IconButton
                    label={t("down", { at: position })}
                    disabled={index === places.length - 1}
                    onClick={() => move(index, 1)}>
                    <ArrowDown aria-hidden />
                  </IconButton>
                  <IconButton
                    label={t("removeAt", { at: position })}
                    onClick={() => {
                      onChange(places.filter((_, other) => other !== index))
                      group.current?.focus()
                    }}>
                    <X aria-hidden />
                  </IconButton>
                </div>
                {isOutside(config, at) ? (
                  <p className={`${ERROR_CLASS} px-2 pb-2`}>{t("outside", { at: position })}</p>
                ) : null}
              </li>
            )
          })}
        </ol>
      ) : null}
      {error ? (
        <p id={errorId} className={ERROR_CLASS}>
          {error}
        </p>
      ) : null}
      <PickButton
        picking={picking}
        label={t("pickPlaces")}
        instruction={t("pickingPlaces")}
        missed={missed}
        onClick={onPick}
      />
      <Coordinates
        legend={t("typePlace")}
        texts={texts}
        error={tried && !typed ? t("wholeNumbers") : undefined}
        onType={(axis, text) => setTexts(texts.map((old, i) => (i === axis ? text : old)))}
        onEnter={addTyped}
      />
      <Button variant="outline" size="sm" className="min-h-11" onClick={addTyped}>
        {t("addPlace")}
      </Button>
    </fieldset>
  )
}

function Conditions({
  config,
  cells,
  conditions,
  picking,
  missed,
  tried,
  error,
  onChange,
  onPick,
  onSelect,
}: {
  config: Config
  cells: Cells
  conditions: BotCondition[]
  picking: boolean
  missed: string | undefined
  tried: boolean
  error: string | undefined
  onChange: (conditions: BotCondition[]) => void
  onPick: () => void
  onSelect: (at: Pos) => void
}) {
  const t = useTranslations("MicrotimingPlayground.editor.bots")
  const errorId = useId()
  const group = useRef<HTMLFieldSetElement>(null)
  return (
    <fieldset
      ref={group}
      tabIndex={-1}
      aria-describedby={error ? errorId : undefined}
      className="focus-ring min-w-0 space-y-3">
      <legend className={LABEL_CLASS}>{t("conditions")}</legend>
      <p className={`${HINT_CLASS} pt-2`}>{t("conditionsHint")}</p>
      {conditions.map((condition, index) => (
        <Condition
          key={`${condition.at.join()} ${conditions.slice(0, index).filter(({ at }) => sameJson(at, condition.at)).length}`}
          state={stateAt(cells, condition.at)}
          condition={condition}
          outside={isOutside(config, condition.at)}
          tried={tried}
          onChange={(props) =>
            onChange(conditions.map((old, i) => (i === index ? { ...old, props } : old)))
          }
          onRemove={() => {
            onChange(conditions.filter((_, other) => other !== index))
            group.current?.focus()
          }}
          onSelect={() => onSelect(condition.at)}
        />
      ))}
      {error ? (
        <p id={errorId} className={ERROR_CLASS}>
          {error}
        </p>
      ) : null}
      <PickButton
        picking={picking}
        label={t("addCondition")}
        instruction={t("pickingCondition")}
        missed={missed}
        onClick={onPick}
      />
    </fieldset>
  )
}

function Condition({
  state,
  condition: { at, props },
  outside,
  tried,
  onChange,
  onRemove,
  onSelect,
}: {
  /** The block in the schematic. Undefined for air. */
  state: string | undefined
  condition: BotCondition
  outside: boolean
  tried: boolean
  onChange: (props: Record<string, string>) => void
  onRemove: () => void
  onSelect: () => void
}) {
  const t = useTranslations("MicrotimingPlayground.editor")
  const current = propertiesOf(state)
  const position = at.join(", ")
  const block = state?.replaceAll(/^minecraft:|\[.*$/g, "") ?? t("page.air")
  return (
    <fieldset aria-label={`${block} (${position})`} className="min-w-0 space-y-2 border p-3">
      <div className="flex items-center gap-2">
        <button
          type="button"
          className="focus-ring type-ui hover:bg-accent/25 min-h-11 min-w-0 flex-1 text-start font-medium wrap-anywhere"
          onClick={onSelect}>
          {block} ({position})
        </button>
        <IconButton label={t("bots.removeAt", { at: position })} onClick={onRemove}>
          <X aria-hidden />
        </IconButton>
      </div>
      {outside ? <p className={ERROR_CLASS}>{t("bots.outside", { at: position })}</p> : null}
      {Object.keys({ ...current, ...props }).map((name) => {
        const value = Object.hasOwn(props, name) ? props[name]! : undefined
        const sample = current[name] ?? value
        return (
          <div key={name}>
            <SwitchField
              label={<code className="mono-label">{name}</code>}
              hint={
                Object.hasOwn(current, name)
                  ? t("bots.now", { value: current[name]! })
                  : t("bots.notInSchematic")
              }
              value={value !== undefined}
              onChange={(on) => {
                const { [name]: _, ...rest } = props
                onChange(on ? { ...props, [name]: current[name] ?? "" } : rest)
                return undefined
              }}
            />
            {value === undefined ? null : (
              <div className="ps-7 pt-2">
                {(sample === "true" || sample === "false") &&
                (value === "true" || value === "false") ? (
                  <ChoiceField
                    label={t("bots.valueOf", { name })}
                    options={(["true", "false"] as const).map((option) => ({
                      value: option,
                      label: option,
                    }))}
                    value={value}
                    onChange={(next) => onChange({ ...props, [name]: next })}
                  />
                ) : (
                  <TextField
                    label={t("bots.valueOf", { name })}
                    hint={t("bots.valueHint")}
                    value={value}
                    error={tried && !value ? t("bots.noValue") : undefined}
                    onChange={(next) => onChange({ ...props, [name]: next })}
                  />
                )}
              </div>
            )}
          </div>
        )
      })}
      {tried && !Object.keys(props).length ? (
        <p className={ERROR_CLASS}>{t("bots.noProperty")}</p>
      ) : null}
    </fieldset>
  )
}
