import {
  advanceSprings,
  buildDots,
  createPointer,
  drawDots,
  hasMovingDots,
  springImpulse,
  type Dot,
  type Rgb,
} from "./geometry"

const throttle = (func: (event: MouseEvent) => void, limit: number) => {
  let lastCall = 0
  return (event: MouseEvent) => {
    const now = performance.now()
    if (now - lastCall >= limit) {
      lastCall = now
      func(event)
    }
  }
}

export interface DotGridRuntimeOptions {
  wrap: HTMLElement
  canvas: HTMLCanvasElement
  circlePath: Path2D
  dotSize: number
  gap: number
  baseColor: string
  baseRgb: Rgb
  activeRgb: Rgb
  proximity: number
  speedTrigger: number
  maxSpeed: number
  returnDuration: number
}

export interface DotGridRuntime {
  dispose(): void
}

export function createDotGridRuntime(options: DotGridRuntimeOptions): DotGridRuntime | null {
  const {
    wrap,
    canvas,
    circlePath,
    dotSize,
    gap,
    baseColor,
    baseRgb,
    activeRgb,
    proximity,
    speedTrigger,
    maxSpeed,
    returnDuration,
  } = options

  const ctx = canvas.getContext("2d")
  if (!ctx) return null

  const reducedQuery = window.matchMedia("(prefers-reduced-motion: reduce)")
  const pointer = createPointer()
  let dots: Dot[] = []
  let rafId = 0
  let running = false
  let inView = true
  let lastActivity = performance.now()
  let lastFrameTime = 0

  const rebuild = () => {
    const { width, height } = wrap.getBoundingClientRect()
    if (width === 0 || height === 0) return
    const dpr = Math.min(window.devicePixelRatio || 1, 2)

    canvas.width = width * dpr
    canvas.height = height * dpr
    canvas.style.width = `${width}px`
    canvas.style.height = `${height}px`
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

    dots = buildDots(width, height, dotSize, gap)
  }

  const drawFrame = () => {
    const { width, height } = wrap.getBoundingClientRect()
    ctx.clearRect(0, 0, width, height)
    drawDots(ctx, dots, circlePath, pointer, baseColor, baseRgb, activeRgb, proximity)
  }

  const stepDots = (now: number) => {
    const dt = lastFrameTime ? Math.min((now - lastFrameTime) / 1000, 0.05) : 0
    lastFrameTime = now
    if (dt === 0) return
    advanceSprings(dots, dt, returnDuration)
  }

  const tick = () => {
    const now = performance.now()
    stepDots(now)
    drawFrame()
    const idleFor = now - lastActivity
    if (!inView || (idleFor > 400 && !hasMovingDots(dots))) {
      running = false
      return
    }
    rafId = requestAnimationFrame(tick)
  }

  const wake = () => {
    if (running || reducedQuery.matches || !inView) return
    running = true
    lastActivity = performance.now()
    rafId = requestAnimationFrame(tick)
  }

  const renderStatic = () => {
    pointer.x = -10000
    pointer.y = -10000
    drawFrame()
  }

  const onMove = (event: MouseEvent) => {
    const now = performance.now()
    const dt = pointer.lastTime ? now - pointer.lastTime : 16
    const dx = event.clientX - pointer.lastX
    const dy = event.clientY - pointer.lastY
    let vx = (dx / dt) * 1000
    let vy = (dy / dt) * 1000
    let speed = Math.hypot(vx, vy)
    if (speed > maxSpeed) {
      const scale = maxSpeed / speed
      vx *= scale
      vy *= scale
      speed = maxSpeed
    }
    pointer.lastTime = now
    pointer.lastX = event.clientX
    pointer.lastY = event.clientY
    pointer.vx = vx
    pointer.vy = vy
    pointer.speed = speed

    const rect = canvas.getBoundingClientRect()
    pointer.x = event.clientX - rect.left
    pointer.y = event.clientY - rect.top

    lastActivity = now

    const impulse = springImpulse(returnDuration)
    for (const dot of dots) {
      const dist = Math.hypot(dot.cx - pointer.x, dot.cy - pointer.y)
      if (speed > speedTrigger && dist < proximity && !dot.inertiaApplied) {
        dot.inertiaApplied = true
        // Push along the cursor's travel vector; the spring integrator
        // carries the dot out and oscillates it back to rest.
        dot.vx += (dot.cx - pointer.x + vx * 0.005) * impulse
        dot.vy += (dot.cy - pointer.y + vy * 0.005) * impulse
      }
    }

    wake()
  }

  const throttledMove = throttle(onMove, 50)

  const onLeave = () => {
    pointer.x = -10000
    pointer.y = -10000
    lastActivity = performance.now()
    wake()
  }

  const onMotionChange = () => {
    if (reducedQuery.matches) {
      for (const dot of dots) {
        dot.xOffset = 0
        dot.yOffset = 0
        dot.vx = 0
        dot.vy = 0
        dot.inertiaApplied = false
      }
      if (running) {
        running = false
        cancelAnimationFrame(rafId)
      }
      renderStatic()
    } else {
      wake()
    }
  }

  const observer = new IntersectionObserver((entries) => {
    inView = entries[entries.length - 1]?.isIntersecting ?? true
    if (!inView && running) {
      running = false
      cancelAnimationFrame(rafId)
    } else if (inView) {
      wake()
    }
  })
  observer.observe(wrap)

  rebuild()
  renderStatic()

  if (!reducedQuery.matches) {
    window.addEventListener("mousemove", throttledMove, { passive: true })
    document.documentElement.addEventListener("mouseleave", onLeave)
  }
  reducedQuery.addEventListener("change", onMotionChange)

  const resize = () => {
    rebuild()
    if (reducedQuery.matches) renderStatic()
    else wake()
  }
  const resizeObserver = new ResizeObserver(resize)
  resizeObserver.observe(wrap)

  return {
    dispose() {
      running = false
      cancelAnimationFrame(rafId)
      observer.disconnect()
      resizeObserver.disconnect()
      if (!reducedQuery.matches) {
        window.removeEventListener("mousemove", throttledMove)
        document.documentElement.removeEventListener("mouseleave", onLeave)
      }
      reducedQuery.removeEventListener("change", onMotionChange)
    },
  }
}
