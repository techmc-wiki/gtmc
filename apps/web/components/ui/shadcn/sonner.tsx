"use client"

import {
  CircleCheckIcon,
  InfoIcon,
  LoaderCircleIcon,
  OctagonXIcon,
  TriangleAlertIcon,
} from "lucide-react"
import { Toaster as Sonner, type ToasterProps } from "sonner"

const TOASTER_ICONS = {
  success: <CircleCheckIcon className="size-4" aria-hidden="true" />,
  info: <InfoIcon className="size-4" aria-hidden="true" />,
  warning: <TriangleAlertIcon className="size-4" aria-hidden="true" />,
  error: <OctagonXIcon className="size-4" aria-hidden="true" />,
  loading: (
    <LoaderCircleIcon
      className="size-4 animate-spin motion-reduce:animate-none"
      aria-hidden="true"
    />
  ),
}

const TOASTER_OPTIONS: ToasterProps["toastOptions"] = {
  className: "mono-label rounded-none border-border-strong bg-overlay text-foreground",
}

const Toaster = ({ ...props }: ToasterProps) => (
  <Sonner
    className="toaster group"
    icons={TOASTER_ICONS}
    toastOptions={TOASTER_OPTIONS}
    {...props}
  />
)

export { Toaster }
