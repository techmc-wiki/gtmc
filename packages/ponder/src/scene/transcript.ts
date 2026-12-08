import { resolveText } from "../i18n"
import { isTextWindowElement } from "./overlay"
import type { PonderScene } from "./scene"

/** Hard cap is far beyond any sane scene; it only guards against runs that never finish. */
const MAX_TRANSCRIPT_TICKS = 12_000

export interface SceneTranscript {
  readonly title: string
  readonly steps: string[]
}

/**
 * Plays a scene headlessly and extracts the text windows it shows, in order.
 *
 * This is the fallback for browsers without WebGPU: the scene still runs (so
 * instructions that depend on earlier state behave), but no rendering happens.
 * The scene is reset to the beginning before returning.
 */
export function collectTranscript(scene: PonderScene, locale: string): SceneTranscript {
  const steps: string[] = []
  const seen = new Set<unknown>()

  scene.begin()
  try {
    let ticks = 0
    while (!scene.finished && ticks < MAX_TRANSCRIPT_TICKS) {
      scene.tick()
      ticks += 1

      for (const element of scene.elements) {
        if (!isTextWindowElement(element) || seen.has(element)) continue
        if (element.fade.get(1) <= 0) continue

        seen.add(element)
        steps.push(resolveText(element.text, locale, element.params))
      }
    }

    return { title: resolveText(scene.title, locale), steps }
  } finally {
    scene.begin()
  }
}
