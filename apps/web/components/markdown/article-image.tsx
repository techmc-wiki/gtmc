"use client"

import { useTranslations } from "next-intl"
import Image from "next/image"
import { useCallback, useState, type CSSProperties, type SyntheticEvent } from "react"

import { MediaViewer } from "@/components/markdown/media-viewer"
import { CornerBrackets } from "@/components/ui/corner-brackets"

interface ArticleImageProps {
  src: string
  alt: string
  style?: CSSProperties
}

/** Tallest a frame may grow so a single image cannot swallow the reader viewport. */
const MAX_FRAME_HEIGHT = "70dvh"

/**
 * Content-addressed article assets and draft assets are already final, and a
 * relative source that has no artifact entry (a broken or unpublished image)
 * cannot be resolved by the optimizer either — pass both through untouched.
 */
function isUnoptimizedSource(src: string): boolean {
  if (src.startsWith("/article-assets/") || src.startsWith("/api/draft-assets/")) return true
  return !src.startsWith("/") && !/^[a-z][a-z\d+.-]*:/i.test(src)
}

export function ArticleImage({ src, alt, style }: ArticleImageProps) {
  const t = useTranslations("CommonA11y")
  const [status, setStatus] = useState<"loading" | "loaded" | "error">("loading")
  const [intrinsic, setIntrinsic] = useState<{ width: number; height: number } | null>(null)

  const handleLoad = useCallback((event: SyntheticEvent<HTMLImageElement>) => {
    const { naturalHeight, naturalWidth } = event.currentTarget
    if (naturalWidth > 0 && naturalHeight > 0) {
      setIntrinsic({ width: naturalWidth, height: naturalHeight })
    }
    setStatus("loaded")
  }, [])

  const handleError = useCallback(() => {
    setStatus("error")
  }, [])

  const isRevealed = status === "loaded"
  // Reserve the intrinsic ratio once known so images never sit in a 16:9 hole,
  // never upscale past their own pixels, and never outgrow the viewport.
  const frameStyle = intrinsic
    ? {
        ...style,
        aspectRatio: `${intrinsic.width} / ${intrinsic.height}`,
        width: `min(100%, ${intrinsic.width}px, calc(${MAX_FRAME_HEIGHT} * ${(
          intrinsic.width / intrinsic.height
        ).toFixed(4)}))`,
      }
    : { ...style, aspectRatio: "16 / 9", width: "100%" }

  return (
    <div
      data-state={status}
      style={frameStyle}
      className={`t-skel article-image-skel relative my-6 max-w-full ${isRevealed ? "is-revealed" : ""}`}>
      <div
        className={`t-skel-skeleton border-border bg-foreground/5 pointer-events-none absolute inset-0 z-10 flex flex-col border p-1 shadow-sm ${
          status === "loading" ? "is-pulsing" : ""
        }`}
        aria-hidden="true">
        <div className="bg-accent/10 relative flex size-full flex-1 items-center justify-center overflow-hidden">
          <CornerBrackets size="size-2" color="border-border" />

          <span className="text-muted-foreground relative z-10 text-[0.5625rem] tracking-widest uppercase select-none">
            {status === "error" ? "// LOAD_FAIL" : "// IMG_LOAD"}
          </span>
        </div>
      </div>

      <MediaViewer
        title={alt}
        trigger={
          <button
            type="button"
            disabled={!isRevealed}
            aria-label={t("viewImage", { alt })}
            className="t-skel-content focus-visible:outline-info absolute inset-0 w-full cursor-zoom-in focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-default">
            <Image
              src={src}
              alt={alt}
              fill
              sizes="100vw"
              loading="lazy"
              onLoad={handleLoad}
              onError={handleError}
              className="border-border bg-foreground/5 border object-contain p-1 shadow-sm"
              unoptimized={isUnoptimizedSource(src)}
            />
          </button>
        }>
        <div className="relative h-[min(75vh,60rem)] w-full">
          <Image
            src={src}
            alt={alt}
            fill
            sizes="96vw"
            className="object-contain"
            unoptimized={isUnoptimizedSource(src)}
          />
        </div>
      </MediaViewer>
    </div>
  )
}
