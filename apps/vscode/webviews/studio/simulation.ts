import {
  type ActionInput,
  actionTargetReason,
  type Blueprint,
  blueprintBounds,
  decodeLitematic,
  LiveSession,
  type LiveTick,
  parseSidecar,
  prepareLive,
  resolveLiveClick,
  type SimContext,
  SimError,
  type World,
} from "@gtmc/microtiming/live"
import { buildTrace, buildTraceView, formatTraceText, type Pos } from "@gtmc/microtiming/wire"
import * as l10n from "@vscode/l10n"

import { type ActionTarget, message } from "./document"
import { local, mountScene, Scene } from "./scene"
import { button, check, el, hint, numeric, select, tools } from "./ui"

// oxlint-disable-next-line import/no-unassigned-import
import "./scene.css"

class Playback {
  readonly scene: Scene
  readonly session: LiveSession
  readonly mode: "live" | "graph"
  readonly actions: { pos: Pos; input: ActionInput }[] = []
  private readonly ctx: SimContext
  private readonly cold: World
  private latest?: LiveTick

  constructor(blueprint: Blueprint, interaction?: string) {
    const text = interaction ?? JSON.stringify({ mode: "live", bounds: blueprintBounds(blueprint) })
    const config = parseSidecar(new TextEncoder().encode(text))
    const { cold, ctx, doors } = prepareLive(blueprint, config)
    const record = cold.record()
    this.ctx = ctx
    this.cold = cold
    this.scene = new Scene(blueprint, record)
    this.mode = config.mode
    this.session = new LiveSession(ctx, record, config.mode === "live" ? config.seed : 0)
    this.session.setDetail(true)
    for (const [id, action] of config.actions) {
      const halves =
        action.type === "door" && !action.half ? (["lower", "upper"] as const) : [action.half]
      for (const half of halves) {
        const input = resolveLiveClick({ ...action, id }, doors, half)
        this.actions.push({ pos: local(input.at, ctx.placementOffset), input })
      }
    }
  }

  actionAt(pos: Pos, preferred?: ActionInput): ActionInput | undefined {
    const tile = this.scene.at(pos)
    if (!tile) return
    const type = this.ctx.ruleset.type(tile.name)?.action
    if (!type || (type === "button" && tile.state.includes("powered=true"))) return
    const configured =
      preferred ??
      this.actions.find((target) => target.pos.every((n, axis) => n === pos[axis]))?.input
    if (configured?.type === type) return configured
    // A bare schematic and newly selected inputs can be tried before declaring an action.
    if (type !== "lever" && type !== "button") return
    const { bounds, placementOffset: offset } = this.ctx
    const at: Pos = [pos[0] + offset[0], pos[1] + offset[1], pos[2] + offset[2]]
    if (at.some((n, axis) => n < bounds.min[axis] || n > bounds.max[axis])) return
    return { id: `preview-${type}`, at, type }
  }

  /** The action a block can be declared as, in the coordinates of the interaction file. */
  targetAt(pos: Pos): ActionTarget | undefined {
    const tile = this.scene.at(pos)
    const type = tile && this.ctx.ruleset.type(tile.name)?.action
    if (!type) return
    const upper = type === "door" && tile.state.includes("half=upper")
    const at: Pos = [pos[0], upper ? pos[1] - 1 : pos[1], pos[2]]
    const { bounds, placementOffset: offset } = this.ctx
    const target: Pos = [at[0] + offset[0], at[1] + offset[1], at[2] + offset[2]]
    if (target.some((n, axis) => n < bounds.min[axis] || n > bounds.max[axis])) return
    const reason = actionTargetReason(this.cold, { type, at: target })
    // A button saved while pressed accepts clicks once it pops out.
    if (reason && reason !== "already_powered") return
    return { type, at }
  }

  step(action?: ActionInput) {
    if (action) this.session.click(action)
    const item = this.session.advance()
    this.latest = item
    // The entry action runs between ticks. It can write to the very same cell as the tick.
    if (item.click) this.scene.apply(item.click.core.delta, this.ctx.placementOffset)
    this.scene.apply(item.frame.core.delta, this.ctx.placementOffset)
    return item
  }

  reset() {
    this.scene.apply(this.session.reset(), this.ctx.placementOffset, true)
    this.latest = undefined
  }

  events(at: number, full: boolean, lang: "en" | "zh" = "en") {
    const { click, frame } =
      this.latest?.tick === at ? this.latest : this.session.replay(at, at, true)[0]
    const { placementOffset } = this.ctx
    const trace = buildTrace(
      { entryFrame: click?.core ?? { delta: [], writes: [], effects: [] }, frames: [frame.core] },
      { entryFrame: click?.events ?? [], frames: [frame.events] },
      { placementOffset },
    )
    // The two trace headers are local. Due times and event origins are already absolute.
    for (const header of trace) header.tick += at - 1
    return formatTraceText(buildTraceView(trace), {
      lang,
      mode: full ? "full" : "compact",
      placementOffset,
    })
  }
}

interface Simulation {
  scene: Scene
  live?: Playback
  warning?: string
}

export function openSimulation(schematic: Uint8Array, interaction?: string): Simulation {
  const blueprint = decodeLitematic(schematic)
  try {
    const live = new Playback(blueprint, interaction)
    return { live, scene: live.scene }
  } catch (error) {
    if (!(error instanceof SimError)) throw error
    const { pos } = error.details
    const warning = Array.isArray(pos)
      ? l10n.t("{0} at [{1}]", message(error), pos.join(", "))
      : message(error)
    return { scene: new Scene(blueprint), warning }
  }
}

function mountPlayback(
  root: HTMLElement,
  live: Playback,
  choose: (pos: Pos, input?: ActionInput) => void,
  redraw: () => void,
  declare?: HTMLButtonElement,
) {
  const { session } = live
  const lang = document.documentElement.lang.startsWith("zh") ? "zh" : "en"
  const time = el("strong", "mt-tick", "GT 0")
  const status = el("span", "mt-hint")
  const use = button(l10n.t("Use block"), () => advance(action), "mt-primary")
  const run = button(l10n.t("Run"), toggle)
  const step = button(l10n.t("Step"), () => {
    pause()
    advance()
  })
  const reset = button(l10n.t("Reset"), () => {
    pause()
    live.reset()
    time.textContent = "GT 0"
    status.textContent = ""
    step.disabled = run.disabled = false
    lastEvent = 0
    inspect()
    redraw()
  })
  const speed = select(
    [
      ["1", "1 GT/s"],
      ["5", "5 GT/s"],
      ["20", "20 GT/s"],
    ],
    "5",
  )
  speed.setAttribute("aria-label", l10n.t("Game ticks per second"))
  const controls = tools(time, step, run, reset, speed, status)
  const actions = tools(use)
  if (declare) actions.append(declare)
  if (live.actions.length) {
    const entries: [string, string][] = [["", l10n.t("Select action…")]]
    for (const { pos, input } of live.actions) {
      const label = input.half === "lower" ? l10n.t("lower") : l10n.t("upper")
      const half = input.half ? ` · ${label}` : ""
      entries.push([input.id, `${input.id}${half} · ${pos.join()}`])
    }
    const choices = select(entries, "")
    choices.setAttribute("aria-label", l10n.t("Select an action target"))
    choices.addEventListener("change", () => {
      if (!choices.value) return
      const target = live.actions[choices.selectedIndex - 1]
      choose(target.pos, target.input)
      choices.value = ""
    })
    actions.prepend(choices)
  }
  const at = numeric(0, 0, 0)
  at.className = "mt-event-tick"
  const full = check(l10n.t("All events"))
  const log = el("pre", "mt-events")
  const history = tools(el("label", "mt-event-label", l10n.t("Events for step"), at), full.element)
  root.append(actions, controls)
  if (live.mode === "graph") {
    root.append(
      hint(
        l10n.t(
          "Live preview with the configured actions and rules. Graph transitions are not applied.",
        ),
      ),
    )
  }
  root.append(history, log)

  let action: ActionInput | undefined
  let timer: number | undefined
  let lastEvent = 0
  function pause() {
    window.clearInterval(timer)
    timer = undefined
    run.textContent = l10n.t("Run")
    speed.disabled = false
  }
  function toggle() {
    if (timer !== undefined) {
      pause()
      inspect()
      return
    }
    run.textContent = l10n.t("Pause")
    speed.disabled = at.disabled = full.control.disabled = true
    log.textContent = l10n.t("Pause to inspect events.")
    timer = window.setInterval(advance, 1000 / Number(speed.value))
  }
  function inspect() {
    const { oldest, newest } = session.window()
    at.min = String(newest ? oldest + 1 : 0)
    at.max = String(newest)
    at.value = String(lastEvent > oldest ? lastEvent : newest)
    at.disabled = full.control.disabled = !newest
    if (newest) renderLog()
    else log.textContent = l10n.t("Step or use a block to inspect the simulation.")
  }
  function renderLog() {
    if (!at.validity.valid) return
    log.textContent =
      live.events(at.valueAsNumber, full.control.checked, lang) ||
      l10n.t("No events for this step.")
    log.scrollTop = 0
  }
  function advance(input?: ActionInput) {
    try {
      const item = live.step(input)
      if (timer === undefined || item.click?.events.length || item.frame.events.length) {
        lastEvent = item.tick
      }
      time.textContent = `GT ${item.tick}`
      const waiting = session.waiting
      if (waiting) pause()
      status.textContent = waiting ? l10n.t("Settled") : ""
      if (timer === undefined) inspect()
      if (item.click?.core.delta.length || item.frame.core.delta.length) redraw()
    } catch (error) {
      if (!(error instanceof SimError)) throw error
      pause()
      run.disabled = step.disabled = use.disabled = true
      status.textContent = l10n.t("{0} · Reset to continue.", message(error))
      inspect()
    }
  }
  at.addEventListener("change", renderLog)
  full.control.addEventListener("change", renderLog)
  inspect()
  return {
    update(pos: Pos | undefined, input?: ActionInput) {
      action = pos && live.actionAt(pos, input)
      use.disabled = !action || step.disabled
      use.textContent =
        action?.type === "button"
          ? l10n.t("Press button")
          : action?.type === "lever"
            ? l10n.t("Toggle lever")
            : l10n.t("Use block")
    },
    dispose: pause,
  }
}

export function mountSimulation(
  root: HTMLElement,
  schematic: Uint8Array,
  interaction: string | undefined,
  onSelect: (pos: Pos, block: string, target?: ActionTarget) => void,
  declare?: HTMLButtonElement,
): () => void {
  const { scene, live, warning } = openSimulation(schematic, interaction)
  const panel = el("div", "mt-simulation")
  root.replaceChildren(panel)
  if (warning) {
    panel.append(el("p", "mt-warning", l10n.t("Viewing geometry only. {0}", warning)))
  }
  const selection = el("code", "mt-selection")
  selection.setAttribute("role", "status")
  let selected: Pos | undefined
  let preferred: ActionInput | undefined
  const view = mountScene(panel, scene, choose)
  panel.append(selection)
  const playback = live && mountPlayback(panel, live, choose, redraw, declare)
  function choose(pos: Pos, input?: ActionInput) {
    const tile = scene.at(pos)
    if (!tile) return
    selected = pos
    preferred = input
    redraw()
    onSelect(pos, tile.name, live?.targetAt(pos))
  }
  function redraw() {
    view.update(selected)
    playback?.update(selected, preferred)
    selection.textContent = selected
      ? `[${selected.join(", ")}] ${scene.at(selected)?.state ?? "minecraft:air"}`
      : l10n.t("Select a block to inspect its state.")
  }
  redraw()
  return () => {
    playback?.dispose()
    view.dispose()
    panel.remove()
  }
}
