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

interface BotFormProps {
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

/** What a field needs to say what is wrong with it. */
interface Checked<T> {
  /** The value in the file, which `invalid` is about. */
  opened: T
  invalid: string | undefined
  /** Apply was pressed, so what is missing is said too. */
  tried: boolean
}

/** What the two lists of a bot take alike. */
interface ListProps<T> extends Checked<T[]> {
  config: Config
  picking: boolean
  /** Why the last pick was not taken. */
  missed: string | undefined
  onChange: (next: T[]) => void
  onPick: () => void
  onSelect: (at: Pos) => void
}

/** Whether a condition names no property, or a property without a value. */
function isIncomplete({ props }: BotFields["when"][number]): boolean {
  const values = Object.values(props)
  return !values.length || values.includes("")
}

/** How often the bot is used. Undefined while the choice or its ticks are missing. */
function botUse(kind: BotUse["kind"] | null, ticks: string): BotUse | undefined {
  if (kind !== "interval") return kind ? { kind } : undefined
  const interval = readWhole(ticks, INTERVAL)
  return interval === undefined ? undefined : { kind, ticks: interval }
}

/** Where the form says why Apply was refused: at the name, or else below the fields. */
function useRefusalText(refusal: EditProblem | undefined) {
  const t = useTranslations("MicrotimingPlayground.editor.bots")
  const problemText = useProblemText()
  const reason =
    refusal?.code === "actionExists" ? t("exists", { name: refusal.id }) : problemText(refusal)
  return refusal && "id" in refusal ? { nameError: reason } : { formError: reason }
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
  const nameInput = useRef<HTMLInputElement>(null)
  const openedUse = opened.use?.kind ?? null
  const [name, setName] = useState(openedName)
  const [block, setBlock] = useState(opened.block)
  const [use, setUse] = useState(openedUse)
  const [ticks, setTicks] = useState(
    opened.use?.kind === "interval" ? String(opened.use.ticks) : "20",
  )
  const [stage, setStage] = useState(opened.stage)
  const [conditions, setConditions] = useState(opened.when)
  const [delay, setDelay] = useState(opened.delay === null ? "" : String(opened.delay))
  const [refusal, setRefusal] = useState<EditProblem>()
  const { nameError, formError } = useRefusalText(refusal)
  const [tried, setTried] = useState(false)
  /** The list that takes the next click in the picture. Only one picks at a time. */
  const [picking, setPicking] = useState<"places" | "condition" | null>(null)
  /** Why the last place or block was not taken. */
  const [missed, setMissed] = useState<string>()
  const wait = readWhole(delay, DELAY)
  const allowed = t("number.allowed", { ...DELAY })

  useEffect(() => nameInput.current?.focus(), [])

  function addPlace(at: Pos): boolean {
    const full = places.length >= MAX_PLACES
    const known = places.some((place) => sameJson(place, at))
    setMissed(
      full
        ? t("bots.full", { max: MAX_PLACES })
        : known
          ? t("bots.known", { at: at.join(", ") })
          : undefined,
    )
    if (full || known) return false
    onPlaces([...places, at])
    return true
  }
  function addCondition(at: Pos) {
    const properties = Object.entries(propertiesOf(stateAt(cells, at)))
    const position = at.join(", ")
    if (!properties.length) return setMissed(t("bots.noProperties", { at: position }))
    if (conditions.some((condition) => sameJson(condition.at, at))) {
      return setMissed(t("bots.known", { at: position }))
    }
    pick(null)
    onSelect(at)
    const props = properties.length === 1 ? Object.fromEntries(properties) : {}
    setConditions([...conditions, { at, props }])
  }
  function pick(list: "places" | "condition" | null) {
    setPicking(list)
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

  function apply() {
    setTried(true)
    const blockReady = block !== "" && (block === opened.block || isBlockState(block))
    const outside = [...places, ...conditions.map(({ at }) => at)].some((at) =>
      isOutside(config, at),
    )
    if (!blockReady || !places.length || outside || conditions.some(isIncomplete)) return
    const often = botUse(use, ticks)
    if (!often || !stage || wait === undefined) return
    const problem = onApply(name, {
      block,
      at: places,
      use: often,
      stage,
      when: conditions,
      delay: wait,
    })
    setRefusal(problem)
    if (problem && "id" in problem) nameInput.current?.focus()
  }

  /** That a choice is still missing, or else what the file has wrong while it stands. */
  const choiceError = (value: string | null, inFile: string | null, path: string) =>
    tried && !value ? t("run.chooseOne") : value === inFile ? invalidAt(path) : undefined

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
        invalid={invalidAt("place/block")}
        tried={tried}
        onChange={setBlock}
      />
      <Places
        config={config}
        places={places}
        opened={opened.at}
        invalid={invalidAt("place/at")}
        tried={tried}
        picking={picking === "places"}
        missed={picking === "condition" ? undefined : missed}
        onAdd={addPlace}
        onChange={(next) => {
          onPlaces(next)
          setMissed(undefined)
        }}
        onPick={() => pick(picking === "places" ? null : "places")}
        onSelect={onSelect}
      />
      <UseField
        use={use}
        ticks={ticks}
        error={choiceError(use, openedUse, "use")}
        onUse={setUse}
        onTicks={setTicks}
      />
      <ChoiceField<BotStage>
        label={t("bots.stage")}
        hint={t("bots.stageHint")}
        options={BOT_STAGES.map((value) => ({ value, label: t(`bots.stages.${value}`) }))}
        value={stage}
        placeholder={t("run.chooseOne")}
        error={choiceError(stage, opened.stage, "stage")}
        onChange={setStage}
      />
      <Conditions
        config={config}
        cells={cells}
        conditions={conditions}
        opened={opened.when}
        invalid={invalidAt("when")}
        tried={tried}
        picking={picking === "condition"}
        missed={picking === "condition" ? missed : undefined}
        onChange={setConditions}
        onPick={() => pick(picking === "condition" ? null : "condition")}
        onSelect={onSelect}
      />
      <TextField
        label={t("bots.delay")}
        hint={`${t("bots.delayHint")} ${allowed}`}
        value={delay}
        error={
          (tried || delay !== "") && wait === undefined
            ? allowed
            : wait === opened.delay
              ? invalidAt("delay")
              : undefined
        }
        numeric
        onChange={setDelay}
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

function BlockField({
  block,
  opened,
  invalid,
  tried,
  onChange,
}: Checked<string> & { block: string; onChange: (block: string) => void }) {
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
  ticks,
  error,
  onUse,
  onTicks,
}: {
  use: BotUse["kind"] | null
  ticks: string
  error: string | undefined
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
        error={error}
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
  invalid,
  tried,
  picking,
  missed,
  onAdd,
  onChange,
  onPick,
  onSelect,
}: ListProps<Pos> & {
  places: Pos[]
  /** Whether the place was taken. */
  onAdd: (at: Pos) => boolean
}) {
  const t = useTranslations("MicrotimingPlayground.editor.bots")
  const errorId = useId()
  const group = useRef<HTMLFieldSetElement>(null)
  // The typed coordinates stay until the place is taken.
  const [texts, setTexts] = useState(NO_TEXT)
  const [triedTyped, setTriedTyped] = useState(false)
  const typed = readPosition(texts)
  const error =
    tried && !places.length ? t("noPlace") : sameJson(places, opened) ? invalid : undefined

  function move(index: number, by: number) {
    const next = [...places]
    const [place] = next.splice(index, 1)
    next.splice(index + by, 0, place!)
    onChange(next)
  }
  function addTyped() {
    setTriedTyped(!typed)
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
        error={triedTyped && !typed ? t("wholeNumbers") : undefined}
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
  opened,
  invalid,
  tried,
  picking,
  missed,
  onChange,
  onPick,
  onSelect,
}: ListProps<BotCondition> & { cells: Cells; conditions: BotCondition[] }) {
  const t = useTranslations("MicrotimingPlayground.editor.bots")
  const errorId = useId()
  const group = useRef<HTMLFieldSetElement>(null)
  const error = sameJson(conditions, opened) ? invalid : undefined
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
        const now = Object.hasOwn(current, name) ? current[name]! : undefined
        const value = Object.hasOwn(props, name) ? props[name]! : undefined
        const sample = now ?? value
        return (
          <div key={name}>
            <SwitchField
              label={<code className="mono-label">{name}</code>}
              hint={now === undefined ? t("bots.notInSchematic") : t("bots.now", { value: now })}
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
