import { resolveText } from "../i18n"
import { paletteTextColor } from "../math"
import type { SceneCamera } from "./camera"
import type { InputWindowElement } from "./elements/input-window"
import type { TextWindowElement } from "./elements/text-window"
import type { PonderScene } from "./scene"

/** CSS viewport size the overlay is laid out in. */
export interface OverlayViewport {
  readonly width: number
  readonly height: number
}

export interface TextWindowView {
  readonly key: string
  readonly text: string
  readonly color: string
  readonly opacity: number
  readonly box: {
    readonly left: number
    readonly top: number
    readonly maxWidth: number
  }
  readonly connector: {
    readonly x: number
    readonly y: number
    readonly length: number
  } | null
}

export interface InputWindowView {
  readonly key: string
  readonly x: number
  readonly y: number
  readonly pointing: "up" | "down" | "left" | "right"
  readonly opacity: number
  readonly action: "left" | "right" | "scroll" | null
  readonly modifier: "sneak" | "ctrl" | null
  readonly item: string | null
}

export interface OverlaySnapshot {
  readonly texts: TextWindowView[]
  readonly inputs: InputWindowView[]
}

/** True for a scene element that renders a text window. */
export function isTextWindowElement(element: unknown): element is TextWindowElement {
  return (
    typeof element === "object" && element !== null && "kind" in element && element.kind === "text"
  )
}

/** True for a scene element that renders a mouse/keyboard input window. */
export function isInputWindowElement(element: unknown): element is InputWindowElement {
  return (
    typeof element === "object" && element !== null && "kind" in element && element.kind === "input"
  )
}

/**
 * Lays out the GUI overlay for one animation frame.
 *
 * Ponder's text windows are positioned in GUI pixels (`viewport / guiScale`)
 * and then multiplied back by `guiScale`, so text keeps its physical size at
 * any viewport resolution.
 */
export function computeOverlay(
  scene: PonderScene,
  camera: SceneCamera,
  viewport: OverlayViewport,
  pt: number,
  locale: string,
): OverlaySnapshot {
  const g = camera.guiScale
  const guiWidth = viewport.width / g
  const guiHeight = viewport.height / g

  const texts: TextWindowView[] = []
  const inputs: InputWindowView[] = []

  for (const element of scene.elements) {
    if (isTextWindowElement(element)) {
      const fade = element.fade.get(pt)
      if (fade < 1 / 16) continue

      texts.push(buildTextWindow(element, camera, guiWidth, guiHeight, g, fade, locale))
      continue
    }

    if (isInputWindowElement(element)) {
      const fade = element.fade.get(pt)
      if (fade < 1 / 16) continue

      inputs.push(buildInputWindow(element, camera, g, fade))
    }
  }

  return { texts, inputs }
}

function buildTextWindow(
  element: TextWindowElement,
  camera: SceneCamera,
  guiWidth: number,
  guiHeight: number,
  guiScale: number,
  fade: number,
  locale: string,
): TextWindowView {
  const pointAt = element.pointAt ?? null
  const anchor = pointAt ? camera.sceneToScreen(pointAt) : null

  const sx = anchor ? anchor[0] / guiScale : guiWidth / 2
  const sy = anchor ? anchor[1] / guiScale : (guiHeight - 200) / 2 + element.independentY - 8

  const yDiff = (guiHeight / 2 - sy - 10) / 100
  let targetX = guiWidth * (6 / 8 + (5 / 8 - 6 / 8) * yDiff * yDiff)
  if (element.nearScene) targetX = Math.min(targetX, sx + 50)

  const maxWidth = Math.min(guiWidth - targetX, 180)

  return {
    key: element.key,
    text: resolveText(element.text, locale, element.params),
    color: element.color ?? paletteTextColor(element.palette),
    opacity: fade,
    box: {
      left: (targetX - 10) * guiScale,
      top: (sy + 3) * guiScale,
      maxWidth: maxWidth * guiScale,
    },
    connector: anchor
      ? {
          x: sx * guiScale,
          y: sy * guiScale,
          length: (targetX - sx) * fade * guiScale,
        }
      : null,
  }
}

function buildInputWindow(
  element: InputWindowElement,
  camera: SceneCamera,
  guiScale: number,
  fade: number,
): InputWindowView {
  const screen = camera.sceneToScreen(element.sceneSpace)
  const slide = 10 * (1 - fade) * guiScale

  let x = screen[0]
  let y = screen[1]
  switch (element.pointing) {
    case "right":
      x -= slide
      break
    case "left":
      x += slide
      break
    case "down":
      y -= slide
      break
    case "up":
      y += slide
      break
  }

  return {
    key: element.key,
    x,
    y,
    pointing: element.pointing,
    opacity: fade,
    action: element.action ?? null,
    modifier: element.modifier ?? null,
    item: element.item ?? null,
  }
}
