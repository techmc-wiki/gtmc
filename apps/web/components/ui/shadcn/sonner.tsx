"use client"

import {
  CircleCheckIcon,
  InfoIcon,
  Loader2Icon,
  OctagonXIcon,
  TriangleAlertIcon,
} from "lucide-react"
import { Toaster as Sonner, type ToasterProps } from "sonner"

const TOASTER_ICONS = {
  success: <CircleCheckIcon className="size-4" />,
  info: <InfoIcon className="size-4" />,
  warning: <TriangleAlertIcon className="size-4" />,
  error: <OctagonXIcon className="size-4" />,
  loading: <Loader2Icon className="size-4 animate-spin" />,
}

const TOASTER_OPTIONS: ToasterProps["toastOptions"] = {
  className:
    "font-mono text-xs rounded-none border-tech-main/40 bg-surface-overlay text-tech-main-dark",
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
