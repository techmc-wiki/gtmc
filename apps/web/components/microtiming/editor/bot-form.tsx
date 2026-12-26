"use client"

import type { Config, EditProblem } from "@gtmc/microtiming/edit"
import type { Pos } from "@gtmc/microtiming/wire"
import { ArrowDown, ArrowUp, X } from "lucide-react"
import { useTranslations } from "next-intl"
import { useEffect, useId, useRef, useState } from "react"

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
  /** The places in the form. The page holds them, for the picture. */
  places: Pos[]
  onPlaces: (places: Pos[]) => void
  onApply: (name: string, fields: BotFields) => EditProblem | undefined
  onCancel: () => void
}

/** Whether a condition names no property, or a property without a value. */
function isIncomplete({ props }: BotFields["when"][number]): boolean {
  const values = Object.values(props)
  return !values.length || values.includes("")
}

/** The fields of the form except the name and the places, as typed. */
interface TypedBot {
  block: string
  use: BotUse["kind"] | null
  ticks: string
  stage: BotStage | null
  conditions: BotCondition[]
  delay: string
}

function useBotDraft(initial: ReadBot) {
  const [block, setBlock] = useState(initial.block)
  const [use, setUse] = useState(initial.use?.kind ?? null)
  const [ticks, setTicks] = useState(
    initial.use?.kind === "interval" ? String(initial.use.ticks) : "20",
  )
  const [stage, setStage] = useState(initial.stage)
  const [conditions, setConditions] = useState(initial.when)
  const [delay, setDelay] = useState(initial.delay === null ? "" : String(initial.delay))
  return {
    block,
    setBlock,
    use,
    setUse,
    ticks,
    setTicks,
    stage,
    setStage,
    conditions,
    setConditions,
    delay,
    setDelay,
  }
}

/** How often the bot is used. Undefined while the choice or its ticks are missing. */
function botUse(kind: BotUse["kind"] | null, ticks: string): BotUse | undefined {
  if (kind !== "interval") return kind ? { kind } : undefined
  const interval = readWhole(ticks, INTERVAL)
  return interval === undefined ? undefined : { kind, ticks: interval }
}

/** The bot to write. Undefined while something in the form is missing or wrong. */
function completeBot(
  config: Config,
  openedBlock: string,
  { block, use: kind, ticks, stage, conditions, delay }: TypedBot,
  places: Pos[],
): BotFields | undefined {
  const blockReady = block !== "" && (block === openedBlock || isBlockState(block))
  const outside = [...places, ...conditions.map(({ at }) => at)].some((at) => isOutside(config, at))
  if (!blockReady || !places.length || outside || conditions.some(isIncomplete)) return
  const use = botUse(kind, ticks)
  const wait = readWhole(delay, DELAY)
  if (!use || !stage || wait === undefined) return
  return { block, at: places, use, stage, when: conditions, delay: wait }
}

/** The typed name, and why the last Apply was refused. */
function useBotName(initialName: string) {
  const t = useTranslations("MicrotimingPlayground.editor.bots")
  const problemText = useProblemText()
  const inputRef = useRef<HTMLInputElement>(null)
  const [name, setName] = useState(initialName)
  const [refusal, setRefusal] = useState<EditProblem>()
  useEffect(() => inputRef.current?.focus(), [])

  const aboutName = refusal !== undefined && "id" in refusal
  const reason =
    refusal?.code === "actionExists" ? t("exists", { name: refusal.id }) : problemText(refusal)
  function rename(next: string) {
    setName(next)
    setRefusal(undefined)
  }
  function answer(problem: EditProblem | undefined) {
    setRefusal(problem)
    if (problem && "id" in problem) inputRef.current?.focus()
  }
  return {
    inputRef,
    name,
    nameError: aboutName ? reason : undefined,
    /** A refusal that is not about the name. */
    formError: aboutName ? undefined : reason,
    rename,
    answer,
  }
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
  places,
  onPlaces,
  onApply,
  onCancel,
}: BotFormProps) {
  const t = useTranslations("MicrotimingPlayground.editor")
  const { inputRef, name, nameError, formError, rename, answer } = useBotName(openedName)
  const draft = useBotDraft(opened)
  const [tried, setTried] = useState(false)

  const { picking, missed, clearMissed, toggle, addPlace } = useBotPicking({
    cells,
    pickInPicture,
    places,
    conditions: draft.conditions,
    onPlaces,
    onConditions: draft.setConditions,
    onSelect,
  })

  function apply() {
    setTried(true)
    const bot = completeBot(config, opened.block, draft, places)
    if (bot) answer(onApply(name, bot))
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
        ref={inputRef}
        label={t("actions.name")}
        hint={t("actions.nameHint")}
        value={name}
        error={nameError}
        onChange={rename}
      />
      <BlockField
        block={draft.block}
        opened={opened.block}
        tried={tried}
        invalid={invalidAt("place/block")}
        onChange={draft.setBlock}
      />
      <Places
        config={config}
        places={places}
        opened={opened.at}
        tried={tried}
        invalid={invalidAt("place/at")}
        picking={picking === "places"}
        missed={picking === "condition" ? undefined : missed}
        onAdd={addPlace}
        onChange={(next) => {
          onPlaces(next)
          clearMissed()
        }}
        onPick={() => toggle("places")}
        onSelect={onSelect}
      />
      <UseField
        use={draft.use}
        opened={opened.use?.kind ?? null}
        ticks={draft.ticks}
        tried={tried}
        invalid={invalidAt("use")}
        onUse={draft.setUse}
        onTicks={draft.setTicks}
      />
      <StageField
        stage={draft.stage}
        opened={opened.stage}
        tried={tried}
        invalid={invalidAt("stage")}
        onChange={draft.setStage}
      />
      <Conditions
        config={config}
        cells={cells}
        conditions={draft.conditions}
        picking={picking === "condition"}
        missed={picking === "condition" ? missed : undefined}
        tried={tried}
        error={sameJson(draft.conditions, opened.when) ? invalidAt("when") : undefined}
        onChange={draft.setConditions}
        onPick={() => toggle("condition")}
        onSelect={onSelect}
      />
      <DelayField
        delay={draft.delay}
        opened={opened.delay}
        tried={tried}
        invalid={invalidAt("delay")}
        onChange={draft.setDelay}
      />
      {formError ? (
        <p role="alert" className={ERROR_CLASS}>
          {formError}
        </p>
      ) : null}
      <FormButtons onCancel={onCancel} />
    </form>
  )
}

function StageField({
  stage,
  opened,
  tried,
  invalid,
  onChange,
}: {
  stage: BotStage | null
  /** The stage in the file, which `invalid` is about. */
  opened: BotStage | null
  tried: boolean
  invalid: string | undefined
  onChange: (stage: BotStage) => void
}) {
  const t = useTranslations("MicrotimingPlayground.editor")
  return (
    <ChoiceField<BotStage>
      label={t("bots.stage")}
      hint={t("bots.stageHint")}
      options={BOT_STAGES.map((value) => ({ value, label: t(`bots.stages.${value}`) }))}
      value={stage}
      placeholder={t("run.chooseOne")}
      error={tried && !stage ? t("run.chooseOne") : stage === opened ? invalid : undefined}
      onChange={onChange}
    />
  )
}

function DelayField({
  delay,
  opened,
  tried,
  invalid,
  onChange,
}: {
  delay: string
  /** The delay in the file, which `invalid` is about. */
  opened: number | null
  tried: boolean
  invalid: string | undefined
  onChange: (delay: string) => void
}) {
  const t = useTranslations("MicrotimingPlayground.editor")
  const allowed = t("number.allowed", { ...DELAY })
  const wait = readWhole(delay, DELAY)
  return (
    <TextField
      label={t("bots.delay")}
      hint={`${t("bots.delayHint")} ${allowed}`}
      value={delay}
      error={
        (tried || delay !== "") && wait === undefined
          ? allowed
          : wait === opened
            ? invalid
            : undefined
      }
      numeric
      onChange={onChange}
    />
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
  opened,
  tried,
  invalid,
  picking,
  missed,
  onAdd,
  onChange,
  onPick,
  onSelect,
}: {
  config: Config
  places: Pos[]
  /** The places in the file, which `invalid` is about. */
  opened: Pos[]
  tried: boolean
  invalid: string | undefined
  picking: boolean
  missed: string | undefined
  /** Whether the place was taken. */
  onAdd: (at: Pos) => boolean
  onChange: (places: Pos[]) => void
  onPick: () => void
  onSelect: (at: Pos) => void
}) {
  const t = useTranslations("MicrotimingPlayground.editor.bots")
  const errorId = useId()
  const group = useRef<HTMLFieldSetElement>(null)
  const error =
    tried && !places.length ? t("noPlace") : sameJson(places, opened) ? invalid : undefined

  return (
    <fieldset
      ref={group}
      tabIndex={-1}
      aria-describedby={error ? errorId : undefined}
      className="focus-ring min-w-0 space-y-3">
      <legend className={LABEL_CLASS}>{t("places")}</legend>
      <p className={`${HINT_CLASS} pt-2`}>{t("placesHint")}</p>
      {places.length ? (
        <PlaceList
          config={config}
          places={places}
          onChange={onChange}
          onRemoved={() => group.current?.focus()}
          onSelect={onSelect}
        />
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
      <TypedPlace onAdd={onAdd} />
    </fieldset>
  )
}

/** The chosen places in their order, each with its buttons. */
function PlaceList({
  config,
  places,
  onChange,
  onRemoved,
  onSelect,
}: {
  config: Config
  places: Pos[]
  onChange: (places: Pos[]) => void
  onRemoved: () => void
  onSelect: (at: Pos) => void
}) {
  const t = useTranslations("MicrotimingPlayground.editor.bots")

  function move(index: number, by: number) {
    const next = [...places]
    const [place] = next.splice(index, 1)
    next.splice(index + by, 0, place!)
    onChange(next)
  }

  return (
    <ol className="divide-border max-h-80 divide-y overflow-y-auto border-y">
      {places.map((at, index) => {
        const position = at.join(", ")
        return (
          // A file may list a place twice, so its position alone is no key.
          <li key={`${position} ${places.slice(0, index).filter((p) => sameJson(p, at)).length}`}>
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
                  onRemoved()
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
  )
}

/** A place typed by its coordinates. The text stays until the place is taken. */
function TypedPlace({ onAdd }: { onAdd: (at: Pos) => boolean }) {
  const t = useTranslations("MicrotimingPlayground.editor.bots")
  const [texts, setTexts] = useState(NO_TEXT)
  const [tried, setTried] = useState(false)
  const typed = readPosition(texts)

  function add() {
    setTried(!typed)
    if (typed && onAdd(typed)) setTexts(NO_TEXT)
  }

  return (
    <>
      <Coordinates
        legend={t("typePlace")}
        texts={texts}
        error={tried && !typed ? t("wholeNumbers") : undefined}
        onType={(axis, text) => setTexts(texts.map((old, i) => (i === axis ? text : old)))}
        onEnter={add}
      />
      <Button variant="outline" size="sm" className="min-h-11" onClick={add}>
        {t("addPlace")}
      </Button>
    </>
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
      {Object.keys({ ...current, ...props }).map((name) => (
        <ConditionProperty
          key={name}
          name={name}
          current={current}
          props={props}
          tried={tried}
          onChange={onChange}
        />
      ))}
      {tried && !Object.keys(props).length ? (
        <p className={ERROR_CLASS}>{t("bots.noProperty")}</p>
      ) : null}
    </fieldset>
  )
}

/** One property of a condition: whether the condition names it, and with which value. */
function ConditionProperty({
  name,
  current,
  props,
  tried,
  onChange,
}: {
  name: string
  /** The properties of the block in the schematic. */
  current: Record<string, string>
  props: Record<string, string>
  tried: boolean
  onChange: (props: Record<string, string>) => void
}) {
  const t = useTranslations("MicrotimingPlayground.editor.bots")
  const now = Object.hasOwn(current, name) ? current[name]! : undefined
  const value = Object.hasOwn(props, name) ? props[name]! : undefined
  return (
    <div>
      <SwitchField
        label={<code className="mono-label">{name}</code>}
        hint={now === undefined ? t("notInSchematic") : t("now", { value: now })}
        value={value !== undefined}
        onChange={(on) => {
          const { [name]: _, ...rest } = props
          onChange(on ? { ...props, [name]: current[name] ?? "" } : rest)
          return undefined
        }}
      />
      {value === undefined ? null : (
        <div className="ps-7 pt-2">
          <PropertyValue
            name={name}
            value={value}
            sample={now ?? value}
            tried={tried}
            onChange={(next) => onChange({ ...props, [name]: next })}
          />
        </div>
      )}
    </div>
  )
}

function isBooleanText(text: string): text is "true" | "false" {
  return text === "true" || text === "false"
}

/** A choice for a true or false property, a text field for any other. */
function PropertyValue({
  name,
  value,
  sample,
  tried,
  onChange,
}: {
  name: string
  value: string
  /** The value in the schematic, or `value` for a property the block lacks. */
  sample: string
  tried: boolean
  onChange: (value: string) => void
}) {
  const t = useTranslations("MicrotimingPlayground.editor.bots")
  return isBooleanText(sample) && isBooleanText(value) ? (
    <ChoiceField
      label={t("valueOf", { name })}
      options={(["true", "false"] as const).map((option) => ({ value: option, label: option }))}
      value={value}
      onChange={onChange}
    />
  ) : (
    <TextField
      label={t("valueOf", { name })}
      hint={t("valueHint")}
      value={value}
      error={tried && !value ? t("noValue") : undefined}
      onChange={onChange}
    />
  )
}
