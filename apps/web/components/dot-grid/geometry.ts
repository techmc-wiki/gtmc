export interface Dot {
  cx: number
  cy: number
  xOffset: number
  yOffset: number
  vx: number
  vy: number
  inertiaApplied: boolean
}

export interface Rgb {
  r: number
  g: number
  b: number
}

export interface Pointer {
  x: number
  y: number
  vx: number
  vy: number
  speed: number
  lastTime: number
  lastX: number
  lastY: number
}

export function createPointer(): Pointer {
  return { x: -10000, y: -10000, vx: 0, vy: 0, speed: 0, lastTime: 0, lastX: 0, lastY: 0 }
}

export function hexToRgb(hex: string): Rgb {
  const m = hex.match(/^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i)
  if (!m) return { r: 0, g: 0, b: 0 }
  return {
    r: parseInt(m[1], 16),
    g: parseInt(m[2], 16),
    b: parseInt(m[3], 16),
  }
}

export function buildDots(width: number, height: number, dotSize: number, gap: number): Dot[] {
  const cols = Math.floor((width + gap) / (dotSize + gap))
  const rows = Math.floor((height + gap) / (dotSize + gap))
  const cell = dotSize + gap

  const gridW = cell * cols - gap
  const gridH = cell * rows - gap

  const extraX = width - gridW
  const extraY = height - gridH

  const startX = extraX / 2 + dotSize / 2
  const startY = extraY / 2 + dotSize / 2

  const dots: Dot[] = []
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const cx = startX + x * cell
      const cy = startY + y * cell
      dots.push({ cx, cy, xOffset: 0, yOffset: 0, vx: 0, vy: 0, inertiaApplied: false })
    }
  }
  return dots
}

/** Damped spring: the trigger adds an impulse, this decays it back to rest. */
export function advanceSprings(dots: readonly Dot[], dt: number, returnDuration: number): void {
  const omega = (2 * Math.PI) / (returnDuration * 0.6)
  const stiffness = omega * omega
  const damping = 0.9 * omega
  for (const dot of dots) {
    if (!dot.inertiaApplied) continue
    dot.vx += (-stiffness * dot.xOffset - damping * dot.vx) * dt
    dot.vy += (-stiffness * dot.yOffset - damping * dot.vy) * dt
    dot.xOffset += dot.vx * dt
    dot.yOffset += dot.vy * dt
    if (
      Math.abs(dot.xOffset) < 0.05 &&
      Math.abs(dot.yOffset) < 0.05 &&
      Math.hypot(dot.vx, dot.vy) < 1
    ) {
      dot.xOffset = 0
      dot.yOffset = 0
      dot.vx = 0
      dot.vy = 0
      dot.inertiaApplied = false
    }
  }
}

export function hasMovingDots(dots: readonly Dot[]): boolean {
  return dots.some((dot) => dot.xOffset !== 0 || dot.yOffset !== 0 || dot.inertiaApplied)
}

export function drawDots(
  ctx: CanvasRenderingContext2D,
  dots: readonly Dot[],
  circlePath: Path2D,
  pointer: Pick<Pointer, "x" | "y">,
  baseColor: string,
  baseRgb: Rgb,
  activeRgb: Rgb,
  proximity: number,
): void {
  const { x: px, y: py } = pointer
  const proxSq = proximity * proximity

  for (const dot of dots) {
    const dx = dot.cx - px
    const dy = dot.cy - py
    const dsq = dx * dx + dy * dy

    let fill = baseColor
    if (dsq <= proxSq) {
      const dist = Math.sqrt(dsq)
      const t = 1 - dist / proximity
      const r = Math.round(baseRgb.r + (activeRgb.r - baseRgb.r) * t)
      const g = Math.round(baseRgb.g + (activeRgb.g - baseRgb.g) * t)
      const b = Math.round(baseRgb.b + (activeRgb.b - baseRgb.b) * t)
      fill = `rgb(${r},${g},${b})`
    }

    ctx.save()
    ctx.translate(dot.cx + dot.xOffset, dot.cy + dot.yOffset)
    ctx.fillStyle = fill
    ctx.fill(circlePath)
    ctx.restore()
  }
}
