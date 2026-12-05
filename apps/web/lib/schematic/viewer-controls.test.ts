import * as THREE from "three"
import { describe, expect, it, vi } from "vite-plus/test"

import { ViewControls } from "./viewer-controls"

/** Just enough DOM for OrbitControls and PointerLockControls to attach in Node. */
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
  }) as unknown as HTMLCanvasElement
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

function setup() {
  const camera = new THREE.PerspectiveCamera(50, 1.5, 0.05, 2000)
  const canvas = fakeCanvas()
  const onChange = vi.fn()
  const controls = new ViewControls(camera, canvas, { onChange, onLockChange: () => {} })
  controls.look([0, 0, 0], [10, 8, 10], 100)
  onChange.mockClear()
  return { camera, canvas, controls, onChange }
}

describe("ViewControls wheel zoom", () => {
  it("lets the page scroll while the viewer is inactive", () => {
    const { camera, canvas, controls, onChange } = setup()
    const before = camera.position.length()
    const event = wheel()

    canvas.dispatchEvent(event)

    expect(event.defaultPrevented).toBe(false)
    expect(camera.position.length()).toBe(before)
    expect(onChange).not.toHaveBeenCalled()
    controls.dispose()
  })

  it("zooms and requests a render on the same wheel event once active", () => {
    const { camera, canvas, controls, onChange } = setup()
    controls.setWheelZoom(true)
    const before = camera.position.length()
    const event = wheel()

    canvas.dispatchEvent(event)

    expect(event.defaultPrevented).toBe(true)
    expect(camera.position.length()).toBeGreaterThan(before)
    // The render loop relies on this; OrbitControls applies wheel zoom inside its own handler.
    expect(onChange).toHaveBeenCalled()
    controls.dispose()
  })
})
