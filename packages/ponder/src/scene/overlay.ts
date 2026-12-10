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
    /**
     * Screen-pixel distance from the overlay's right edge. Set for a floating
     * tag laid out left of its block: the renderer positions the box with
     * `right` (so it grows leftwards), while `left` still carries the anchored
     * right edge for snapshot comparison.
     */
    readonly right?: number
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
 * Estimated CSS metrics of a rendered text window, in screen pixels.
 *
 * `computeOverlay` runs off-DOM, so floating tags are measured from the
 * renderer's classes (`text-sm`, `leading-snug`, `px-2`, `py-1`, borders)
 * instead of from the real layout box. Action labels are short, so the
 * estimate only has to predict line wrapping closely enough to space tags.
 */
const TEXT_FONT_PX = 14
const TEXT_LINE_HEIGHT_PX = TEXT_FONT_PX * 1.375
const TEXT_CHROME_X_PX = 19
const TEXT_CHROME_Y_PX = 10
const TEXT_NARROW_CHAR_PX = TEXT_FONT_PX * 0.514
const TEXT_WIDE_CHAR_PX = TEXT_FONT_PX
/** Cap on a floating tag's width, in GUI pixels, matching the ordinary windows. */
const FLOAT_MAX_WIDTH_GUI = 180
/** Screen-pixel margin kept between a floating tag and the viewport edge. */
const FLOAT_MARGIN = 8
/** Screen-pixel gap between a block and its floating tag. */
const FLOAT_LEADER_GAP = 12
/** Smallest layout width a floating tag may claim. */
const FLOAT_MIN_WIDTH = 48
/** Minimum vertical gap between floating tags, in GUI pixels. */
const FLOAT_MIN_GAP_GUI = 4

/** One floating tag collected during the first overlay pass. */
interface FloatingTag {
  readonly element: TextWindowElement
  readonly fade: number
  readonly text: string
  readonly color: string
  readonly anchorX: number
  readonly anchorY: number
  readonly naturalWidth: number
  readonly slot: number
}

/** A laid-out floating tag and the `texts` slot it fills. */
interface FloatingTagLayout {
  readonly slot: number
  readonly view: TextWindowView
}

/**
 * Lays out the GUI overlay for one animation frame.
 *
 * Ponder's text windows are positioned in GUI pixels (`viewport / guiScale`)
 * and then multiplied back by `guiScale`, so text keeps its physical size at
 * any viewport resolution.
 *
 * Floating tags (`floatNear`) are a second pass: they are placed beside their
 * projected anchors in screen pixels, stacked so they never overlap.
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

  const textSlots: (TextWindowView | null)[] = []
  const floating: FloatingTag[] = []
  const inputs: InputWindowView[] = []

  for (const element of scene.elements) {
    if (isTextWindowElement(element)) {
      const fade = element.fade.get(pt)
      if (fade < 1 / 16) continue

      const pointAt = element.pointAt
      if (element.floatNear && pointAt) {
        const anchor = camera.sceneToScreen(pointAt)
        const text = resolveText(element.text, locale, element.params)
        floating.push({
          element,
          fade,
          text,
          color: element.color ?? paletteTextColor(element.palette),
          anchorX: Math.min(Math.max(anchor[0], FLOAT_MARGIN), viewport.width - FLOAT_MARGIN),
          anchorY: anchor[1],
          naturalWidth: estimateTextWidth(text),
          slot: textSlots.length,
        })
        textSlots.push(null)
        continue
      }

      textSlots.push(buildTextWindow(element, camera, guiWidth, guiHeight, g, fade, locale))
      continue
    }

    if (isInputWindowElement(element)) {
      const fade = element.fade.get(pt)
      if (fade < 1 / 16) continue

      inputs.push(buildInputWindow(element, camera, g, fade))
    }
  }

  for (const { slot, view } of layoutFloatingTags(floating, viewport, g)) {
    textSlots[slot] = view
  }

  const texts = textSlots.filter((view): view is TextWindowView => view !== null)

  return { texts, inputs }
}

/**
 * Places floating tags beside their blocks and stacks them by anchor.
 *
 * Tags normally sit to the right of the anchor column, which keeps the leader
 * non-negative; a tag flips to the left of its anchor only when the right side
 * would push it past the viewport. One column is shared per side so leaders
 * stay short relative to the anchor cluster.
 */
function layoutFloatingTags(
  tags: readonly FloatingTag[],
  viewport: OverlayViewport,
  guiScale: number,
): FloatingTagLayout[] {
  if (tags.length === 0) return []

  const { width, height } = viewport
  const cap = Math.min(FLOAT_MAX_WIDTH_GUI * guiScale, width - FLOAT_MARGIN * 2)
  const rightmost = width - FLOAT_MARGIN - FLOAT_MIN_WIDTH

  // Default to the right of the anchor; left only when the right side clips.
  const onRight = tags.map(
    (tag) =>
      tag.anchorX <= width / 2 ||
      tag.anchorX + FLOAT_LEADER_GAP + Math.min(tag.naturalWidth, cap) <= width - FLOAT_MARGIN,
  )

  // Right column: just past the rightmost anchor that still fits. Tags that
  // the clamped column would leave behind flip to the left side.
  let rightColumn = 0
  for (let pass = 0; pass <= tags.length; pass += 1) {
    let farthest: number | null = null
    for (let i = 0; i < tags.length; i += 1) {
      if (onRight[i] && (farthest === null || tags[i].anchorX > farthest)) {
        farthest = tags[i].anchorX
      }
    }
    if (farthest === null) break

    const wanted = farthest + FLOAT_LEADER_GAP
    rightColumn = Math.min(wanted, rightmost)
    if (wanted <= rightmost) break

    let changed = false
    for (let i = 0; i < tags.length; i += 1) {
      if (onRight[i] && tags[i].anchorX + FLOAT_LEADER_GAP > rightColumn) {
        onRight[i] = false
        changed = true
      }
    }
    if (!changed) break
  }

  // Left column: just before the leftmost anchor placed on the left side.
  let nearest: number | null = null
  for (let i = 0; i < tags.length; i += 1) {
    if (!onRight[i] && (nearest === null || tags[i].anchorX < nearest)) nearest = tags[i].anchorX
  }
  const leftColumn =
    nearest === null ? 0 : Math.max(nearest - FLOAT_LEADER_GAP, FLOAT_MARGIN + FLOAT_MIN_WIDTH)

  const layouts = tags.map((tag, i) => {
    const right = onRight[i]
    const column = right ? rightColumn : Math.min(leftColumn, tag.anchorX - FLOAT_LEADER_GAP)
    const available = right ? width - FLOAT_MARGIN - column : column - FLOAT_MARGIN
    const maxWidth = Math.min(cap, Math.max(available, FLOAT_MIN_WIDTH))
    const lines = Math.max(1, Math.ceil(tag.naturalWidth / maxWidth))
    const tagHeight = TEXT_CHROME_Y_PX + lines * TEXT_LINE_HEIGHT_PX
    const top = tag.anchorY - tagHeight / 2

    return {
      tag,
      right,
      column,
      maxWidth,
      height: tagHeight,
      desiredTop: top,
      top,
    }
  })

  // Stack by anchor order, then push tags apart from the top down.
  layouts.sort((a, b) => a.tag.anchorY - b.tag.anchorY || a.tag.slot - b.tag.slot)
  const minGap = FLOAT_MIN_GAP_GUI * guiScale
  for (let i = 0; i < layouts.length; i += 1) {
    const current = layouts[i]
    const previous = i > 0 ? layouts[i - 1] : null
    const floor = previous ? previous.top + previous.height + minGap : FLOAT_MARGIN
    if (current.top < floor) current.top = floor
  }

  // The forward pass only ever pushes down, so share the displacement across
  // the stack to keep every tag as close to its anchor as possible.
  let displacement = 0
  for (const layout of layouts) displacement += layout.top - layout.desiredTop
  displacement /= layouts.length
  if (displacement !== 0) {
    for (const layout of layouts) layout.top -= displacement
  }

  // Keep the whole stack inside the viewport while preserving its order and
  // gaps; a stack taller than the viewport pins to the top edge.
  const first = layouts[0]
  const last = layouts[layouts.length - 1]
  const stackHeight = last.top + last.height - first.top
  const stackTop =
    stackHeight > height - FLOAT_MARGIN * 2
      ? FLOAT_MARGIN
      : Math.min(Math.max(first.top, FLOAT_MARGIN), height - FLOAT_MARGIN - stackHeight)
  const shift = stackTop - first.top
  if (shift !== 0) {
    for (const layout of layouts) layout.top += shift
  }

  return layouts.map(({ tag, right, column, maxWidth, height: tagHeight, top }) => {
    const length = Math.max(0, (right ? column - tag.anchorX : tag.anchorX - column) * tag.fade)

    return {
      slot: tag.slot,
      view: {
        key: tag.element.key,
        text: tag.text,
        color: tag.color,
        opacity: tag.fade,
        box: {
          left: column,
          top,
          maxWidth,
          right: right ? undefined : width - column,
        },
        connector: {
          x: right ? tag.anchorX : tag.anchorX - length,
          y: top + tagHeight / 2,
          length,
        },
      },
    }
  })
}

function estimateTextWidth(text: string): number {
  let width = TEXT_CHROME_X_PX
  for (const char of text) {
    const codePoint = char.codePointAt(0) ?? 0
    width += codePoint >= 0x2e80 ? TEXT_WIDE_CHAR_PX : TEXT_NARROW_CHAR_PX
  }
  return width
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
