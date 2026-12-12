"use client"

import {
  SliderControl,
  SliderIndicator,
  Slider as SliderRoot,
  SliderThumb as SliderThumbPrimitive,
  SliderTrack as SliderTrackPrimitive,
} from "@ui-sdk/react/slider"
import * as React from "react"

import { cn } from "@/lib/cn"

function Slider<Value extends number | number[] = number | number[]>({
  className,
  children,
  ...props
}: React.ComponentProps<typeof SliderRoot<Value>>) {
  return (
    <SliderRoot
      data-slot="slider"
      thumbAlignment="edge"
      className={cn(
        "relative flex w-full touch-none items-center select-none data-[disabled]:opacity-50",
        "data-[orientation=vertical]:h-full data-[orientation=vertical]:w-auto data-[orientation=vertical]:flex-col",
        className,
      )}
      {...props}>
      <SliderControl
        data-slot="slider-control"
        className={cn(
          "relative flex w-full touch-none items-center select-none",
          "data-[orientation=vertical]:h-full data-[orientation=vertical]:min-h-40 data-[orientation=vertical]:w-auto data-[orientation=vertical]:flex-col",
        )}>
        {children}
      </SliderControl>
    </SliderRoot>
  )
}

function SliderTrack({ className, ...props }: React.ComponentProps<typeof SliderTrackPrimitive>) {
  return (
    <SliderTrackPrimitive
      data-slot="slider-track"
      className={cn(
        "relative grow",
        "data-[orientation=horizontal]:w-full data-[orientation=vertical]:h-full data-[orientation=vertical]:w-1",
        className,
      )}
      {...props}
    />
  )
}

function SliderRange({ className, ...props }: React.ComponentProps<typeof SliderIndicator>) {
  return (
    <SliderIndicator
      data-slot="slider-indicator"
      className={cn(
        "data-[orientation=horizontal]:h-full data-[orientation=vertical]:w-full",
        className,
      )}
      {...props}
    />
  )
}

function SliderThumb({ className, ...props }: React.ComponentProps<typeof SliderThumbPrimitive>) {
  return (
    <SliderThumbPrimitive
      data-slot="slider-thumb"
      className={cn(
        "relative block shrink-0 outline-none has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring disabled:pointer-events-none",
        className,
      )}
      {...props}
    />
  )
}

export { Slider, SliderRange, SliderThumb, SliderTrack }
