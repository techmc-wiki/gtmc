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

import { type ActionTarget, actionType, blockName, isPosition, message, record } from "./document"
import type { Picture } from "./picture"
import { local, mountScene, Scene } from "./scene"
import type { Textures } from "./textures"
import { button, check, el, hint, numeric, select, tools } from "./ui"

// oxlint-disable-next-line import/no-unassigned-import
import "./scene.css"

class Playback {
  readonly scene: Scene
  readonly session: LiveSession
  readonly mode: "live" | "graph"
  private readonly actions: { pos: Pos; input: ActionInput }[] = []
  private readonly ctx: SimContext
  private readonly cold: World
  private latest?: LiveTick

  constructor(blueprint: Blueprint, interaction?: string) {
    const text = interaction ?? JSON.stringify({ mode: "live", bounds: blueprintBounds(blueprint) })
    const config = parseSidecar(new TextEncoder().encode(text))
    const { cold, ctx, doors } = prepareLive(blueprint, config)
    const start = cold.record()
    this.ctx = ctx
    this.cold = cold
    this.scene = new Scene(blueprint, start)
    this.mode = config.mode
    this.session = new LiveSession(ctx, start, config.mode === "live" ? config.seed : 0)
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

  /** Simulation coordinates of a block, or undefined outside the simulated range. */
  private placed([x, y, z]: Pos): Pos | undefined {
    const { bounds, placementOffset: offset } = this.ctx
    const at: Pos = [x + offset[0], y + offset[1], z + offset[2]]
    if (at.every((n, axis) => n >= bounds.min[axis] && n <= bounds.max[axis])) return at
  }

  actionAt(pos: Pos): ActionInput | undefined {
    const tile = this.scene.at(pos)
    if (!tile) return
    const type = this.ctx.ruleset.type(tile.name)?.action
    if (!type || (type === "button" && tile.state.includes("powered=true"))) return
    const configured = this.actions.find((target) =>
      target.pos.every((n, axis) => n === pos[axis]),
    )?.input
    if (configured?.type === type) return configured
    // A bare schematic and newly selected inputs can be tried before declaring an action.
    if (type !== "lever" && type !== "button") return
    const at = this.placed(pos)
    return at && { id: `preview-${type}`, at, type }
  }

  /** Why the simulator would refuse an action on this target. */
  refusal({ type, at }: ActionTarget): string | undefined {
    const placed = this.placed(at)
    if (!placed) return l10n.t("This block is outside the simulated range.")
    // A button saved while pressed is fine: it accepts clicks once it pops out.
    switch (actionTargetReason(this.cold, { type, at: placed })) {
      case "cannot_open_by_hand":
        return l10n.t("This block only opens with redstone.")
      case "type_mismatch":
        return l10n.t("The simulation moved this block here. Press Reset, then choose it again.")
    }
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
    const { pos, blocks } = error.details
    const places = Array.isArray(blocks) ? blocks.map((block) => record(block).at) : [pos]
    const at = places.filter(isPosition).map((place) => `[${place.join(", ")}]`)
    const warning = at.length ? l10n.t("{0} at {1}", message(error), at.join(", ")) : message(error)
    return { scene: new Scene(blueprint), warning }
  }
}

/** The action a block can be declared as, or the reason it cannot be one. */
export function targetAt({ scene, live }: Simulation, pos: Pos): ActionTarget | string {
  const tile = scene.at(pos)
  const type = tile && actionType(tile.name)
  if (!type) return l10n.t("This block is not interactive.")
  const upper = type === "door" && tile.state.includes("half=upper")
  const target: ActionTarget = { type, at: upper ? [pos[0], pos[1] - 1, pos[2]] : pos }
  // Without a simulation the type has to do, so that rejected settings can be repaired.
  return live?.refusal(target) ?? target
}

function mountPlayback(
  root: HTMLElement,
  controls: HTMLElement,
  live: Playback,
  redraw: () => void,
) {
  const { session } = live
  const lang = document.documentElement.lang.startsWith("zh") ? "zh" : "en"
  const time = el("strong", "mt-tick", "GT 0")
  const status = el("span", "mt-hint")
  status.setAttribute("role", "status")
  const use = button(
    l10n.t("Use block"),
    () => {
      play()
      advance(action)
    },
    "mt-primary",
  )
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
    "20",
  )
  speed.setAttribute("aria-label", l10n.t("Game ticks per second"))
  controls.append(tools(step, run, reset, speed, time, status))
  const at = numeric(0, 0, 0)
  at.className = "mt-event-tick"
  const full = check(l10n.t("All events"))
  const log = el("pre", "mt-events")
  const history = tools(el("label", "mt-event-label", l10n.t("Events for step"), at), full.element)
  if (live.mode === "graph") {
    root.append(
      hint(l10n.t("This preview uses your actions and rules. It does not follow the flow.")),
    )
  }
  const events = el("details", "mt-log", el("summary", "", l10n.t("Event log")), history, log)
  events.open = true
  root.append(events)

  let action: ActionInput | undefined
  let timer: number | undefined
  let lastEvent = 0
  function pause() {
    window.clearInterval(timer)
    timer = undefined
    run.textContent = l10n.t("Run")
    speed.disabled = false
  }
  function play() {
    window.clearInterval(timer)
    run.textContent = l10n.t("Pause")
    speed.disabled = at.disabled = full.control.disabled = true
    log.textContent = l10n.t("Pause to inspect events.")
    timer = window.setInterval(advance, 1000 / Number(speed.value))
  }
  function stop() {
    if (timer === undefined) return
    pause()
    inspect()
  }
  function toggle() {
    if (timer === undefined) play()
    else stop()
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
    use,
    update(pos: Pos | undefined) {
      action = pos && live.actionAt(pos)
      use.disabled = !action || step.disabled
      // A pressed button has no action until it pops out, but keeps its label.
      const type = pos && actionType(live.scene.nameAt(pos))
      use.textContent =
        type === "button"
          ? l10n.t("Press button")
          : type === "lever"
            ? l10n.t("Toggle lever")
            : l10n.t("Use block")
    },
    stop,
    dispose: pause,
  }
}

export interface SimulationPicture extends Picture {
  /** Draw blocks with textures, or in flat colors without any. */
  texture(textures?: Textures): void
  dispose(): void
}

export function mountSimulation(
  root: HTMLElement,
  schematic: Uint8Array,
  interaction: string | undefined,
  onSelect: (pos: Pos, block: string) => void,
  declare?: HTMLButtonElement,
): SimulationPicture {
  const simulation = openSimulation(schematic, interaction)
  const { scene, live, warning } = simulation
  const panel = el("div", "mt-simulation")
  root.replaceChildren(panel)
  if (warning) {
    panel.append(el("p", "mt-warning", l10n.t("Viewing geometry only. {0}", warning)))
  }
  const controls = el("div", "mt-controls")
  const view = mountScene(panel, scene, choose, (picking) => {
    if (picking) playback?.stop()
    controls.inert = picking
  })
  const title = el("strong", "mt-block")
  title.setAttribute("role", "status")
  const state = el("code", "mt-selection")
  const details = el("details", "", el("summary", "", l10n.t("Full block state")), state)
  const row = tools(title)
  controls.append(row, details)
  panel.append(controls)
  const playback = live && mountPlayback(panel, controls, live, redraw)
  if (playback) row.append(playback.use)
  if (declare) row.append(declare)
  let selected: Pos | undefined
  function choose(pos: Pos) {
    selected = pos
    redraw()
    onSelect(pos, scene.nameAt(pos))
  }
  function redraw() {
    view.update(selected)
    playback?.update(selected)
    const text = selected ? scene.label(selected) : l10n.t("Select a block in the picture.")
    // Setting the same text on every tick would make screen readers repeat it.
    if (title.textContent !== text) title.textContent = text
    details.hidden = !selected
    if (selected) state.textContent = scene.at(selected)?.state ?? "minecraft:air"
  }
  redraw()
  return {
    bounds: scene.bounds,
    frame: view.frame,
    mark: view.mark,
    select: choose,
    name: (pos) => blockName(scene.nameAt(pos)),
    pick: view.pick,
    watchTurn: view.watchTurn,
    target: (pos) => targetAt(simulation, pos),
    texture: view.texture,
    dispose() {
      playback?.dispose()
      view.dispose()
      panel.remove()
    },
  }
}
