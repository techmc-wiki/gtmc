import { describe, expect, it, vi } from "vite-plus/test"

import { ViewControls } from "./viewer-controls"

/** Just enough DOM for the control's listeners to attach in Node. */
function fakeCanvas() {
  const ownerDocument = Object.assign(new EventTarget(), { pointerLockElement: null })
  return Object.assign(new EventTarget(), {
    ownerDocument,
    style: {} as CSSStyleDeclaration,
    clientWidth: 300,
    clientHeight: 200,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 300, height: 200 }),
    getRootNode: () => ownerDocument,
    setPointerCapture() {},
    releasePointerCapture() {},
    requestPointerLock: () => Promise.resolve(),
  }) as unknown as HTMLElement
}

function wheel() {
  return Object.assign(new Event("wheel", { cancelable: true }), {
    deltaY: 120,
    deltaMode: 0,
    clientX: 150,
    clientY: 100,
    ctrlKey: false,
  })
}

function pointer(
  type: "pointerdown" | "pointermove" | "pointerup" | "pointercancel",
  pointerType: string,
  x: number,
  y: number,
) {
  return Object.assign(new Event(type, { cancelable: true }), {
    pointerId: 7,
    pointerType,
    button: 0,
    buttons: 1,
    pageX: x,
    pageY: y,
    clientX: x,
    clientY: y,
  })
}

function setup() {
  const canvas = fakeCanvas()
  const onChange = vi.fn()
  const controls = new ViewControls(canvas, { onChange, onLockChange: () => {} })
  controls.setAspect(1.5)
  controls.look([0, 0, 0], [10, 8, 10], 100)
  onChange.mockClear()
  return { canvas, controls, onChange }
}

function settle(controls: ViewControls) {
  for (let i = 0; i < 400; i++) controls.update(1 / 60)
}

describe("ViewControls wheel zoom", () => {
  it("lets the page scroll while the viewer is inactive", () => {
    const { canvas, controls, onChange } = setup()
    const before = controls.distance
    const event = wheel()

    canvas.dispatchEvent(event)

    expect(event.defaultPrevented).toBe(false)
    expect(controls.distance).toBe(before)
    expect(onChange).not.toHaveBeenCalled()
    controls.dispose()
  })

  it("zooms and requests a render on the same wheel event once active", () => {
    const { canvas, controls, onChange } = setup()
    controls.setWheelZoom(true)
    const before = controls.distance
    const event = wheel()

    canvas.dispatchEvent(event)

    expect(event.defaultPrevented).toBe(true)
    expect(controls.distance).toBeGreaterThan(before)
    // The render loop relies on this; the wheel handler applies the zoom itself.
    expect(onChange).toHaveBeenCalled()
    controls.dispose()
  })
})

describe("ViewControls touch gestures", () => {
  it("leaves a touch drag to the page until the viewer is active", () => {
    const { canvas, controls, onChange } = setup()
    const before = [...controls.position]
    controls.beginGesture("touch", false)

    canvas.dispatchEvent(pointer("pointerdown", "touch", 100, 100))
    canvas.ownerDocument.dispatchEvent(pointer("pointermove", "touch", 200, 100))
    canvas.ownerDocument.dispatchEvent(pointer("pointerup", "touch", 200, 100))
    settle(controls)

    expect(onChange).not.toHaveBeenCalled()
    expect([...controls.position]).toEqual(before)
    controls.dispose()
  })

  it("turns less per pixel for a finger than for a mouse", () => {
    function drag(pointerType: string): number {
      const { canvas, controls } = setup()
      controls.beginGesture(pointerType, true)
      const before = controls.azimuth
      canvas.dispatchEvent(pointer("pointerdown", pointerType, 100, 100))
      canvas.ownerDocument.dispatchEvent(pointer("pointermove", pointerType, 200, 100))
      canvas.ownerDocument.dispatchEvent(pointer("pointerup", pointerType, 200, 100))
      settle(controls)
      const turned = Math.abs(controls.azimuth - before)
      controls.dispose()
      return turned
    }

    const mouseTurn = drag("mouse")
    const touchTurn = drag("touch")

    expect(mouseTurn).toBeGreaterThan(0)
    expect(touchTurn / mouseTurn).toBeCloseTo(0.4, 2)
  })
})

describe("ViewControls look", () => {
  it("builds finite matrices from a framed position and target", () => {
    const { controls } = setup()

    controls.look([-1, 2, 3], [9, -4, 12], 80)

    expect(controls.viewProjection).toHaveLength(16)
    for (const value of controls.viewProjection) expect(Number.isFinite(value)).toBe(true)
    for (const axis of [
      controls.cameraRight,
      controls.cameraUp,
      controls.position,
      controls.target,
    ]) {
      for (const value of axis) expect(Number.isFinite(value)).toBe(true)
    }
    expect(controls.distance).toBeCloseTo(Math.hypot(10, -6, 9))
    controls.dispose()
  })
})
