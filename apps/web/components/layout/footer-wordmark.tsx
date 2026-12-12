"use client"

import * as React from "react"

import { ParticleObject } from "@/components/canvasui/ParticleObject"
import { useTheme } from "@/lib/theme"

export function FooterWordmark() {
  const { resolvedTheme } = useTheme()
  const isDark = resolvedTheme === "dark"
  const [isCompact, setIsCompact] = React.useState(false)

  React.useEffect(() => {
    const viewport = window.matchMedia("(max-width: 39.999rem)")
    const update = () => setIsCompact(viewport.matches)
    update()
    viewport.addEventListener("change", update)
    return () => viewport.removeEventListener("change", update)
  }, [])

  const particleText = isCompact ? "GTMC" : "Graduate Texts in Minecraft"

  const src = React.useMemo(() => {
    const fill = isDark ? "#e7ecf4" : "#20283c"
    const svgWidth = Math.max(1000, Math.ceil(particleText.length * 130 + 300))
    const svgHeight = 240
    const fontSize = 190
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${svgWidth}" height="${svgHeight}" viewBox="0 0 ${svgWidth} ${svgHeight}"><text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" font-family="STIX Two Text, Noto Serif SC, Georgia, serif" font-size="${fontSize}" font-weight="200" fill="${fill}">${particleText}</text></svg>`
    return `data:image/svg+xml,${encodeURIComponent(svg)}`
  }, [isDark, particleText])

  return (
    <>
      {/* Complete static fallback when WebGL is unavailable. */}
      <p className="display-title text-muted-foreground pointer-events-none absolute inset-0 flex translate-y-[7%] items-center justify-center text-center text-[31cqi] leading-[0.78] tracking-[-0.03em] whitespace-nowrap select-none">
        GTMC
      </p>
      <ParticleObject
        src={src}
        count={18000}
        size={1.5}
        sizeVariance={0.1}
        scale={isCompact ? 4.75 : 10}
        floatIntensity={1}
        rotationIntensity={0.45}
        floatSpeed={1.6}
        fov={15}
        cameraDistance={12}
        className="h-full w-full"
      />
    </>
  )
}
