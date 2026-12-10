"use client"

import * as SheetPrimitive from "@ui-sdk/react/dialog"
import { XIcon } from "lucide-react"
import * as React from "react"

import { Button } from "@/components/ui/shadcn/button"
import { cn } from "@/lib/cn"

function Sheet({ ...props }: React.ComponentProps<typeof SheetPrimitive.Dialog>) {
  return <SheetPrimitive.Dialog {...props} />
}

function SheetTrigger({ ...props }: React.ComponentProps<typeof SheetPrimitive.DialogTrigger>) {
  return <SheetPrimitive.DialogTrigger data-slot="sheet-trigger" {...props} />
}

function SheetClose({ ...props }: React.ComponentProps<typeof SheetPrimitive.DialogClose>) {
  return <SheetPrimitive.DialogClose data-slot="sheet-close" {...props} />
}

function SheetOverlay({
  className,
  ...props
}: React.ComponentProps<typeof SheetPrimitive.DialogBackdrop>) {
  return (
    <SheetPrimitive.DialogBackdrop
      data-slot="sheet-overlay"
      className={cn("t-overlay fixed inset-0 bg-tech-main-dark/25", className)}
      {...props}
    />
  )
}

function SheetContent({
  className,
  children,
  side = "right",
  showCloseButton = true,
  initialFocus,
  ...props
}: Omit<React.ComponentProps<typeof SheetPrimitive.DialogContent>, "children"> & {
  children?: React.ReactNode
  side?: "top" | "right" | "bottom" | "left"
  showCloseButton?: boolean
}) {
  return (
    <>
      <SheetOverlay />
      <SheetPrimitive.DialogContent
        data-slot="sheet-content"
        data-side={side}
        initialFocus={initialFocus}
        className={cn(
          "t-sheet overscroll-contain fixed flex flex-col bg-background shadow-lg",
          side === "right" && "t-sheet--right inset-y-0 right-0 h-full w-3/4 border-l sm:max-w-sm",
          side === "left" && "t-sheet--left inset-y-0 left-0 h-full w-3/4 border-r sm:max-w-sm",
          side === "top" && "t-sheet--top inset-x-0 top-0 h-auto border-b",
          side === "bottom" && "t-sheet--bottom inset-x-0 bottom-0 h-auto border-t",
          className,
        )}
        {...props}>
        {children}
        {showCloseButton && (
          <SheetPrimitive.DialogClose
            render={<Button variant="ghost" size="icon" className="absolute top-2 right-2" />}>
            <XIcon />
            <span className="sr-only">Close</span>
          </SheetPrimitive.DialogClose>
        )}
      </SheetPrimitive.DialogContent>
    </>
  )
}

function SheetHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sheet-header"
      className={cn("flex flex-col gap-1.5 p-4", className)}
      {...props}
    />
  )
}

function SheetFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sheet-footer"
      className={cn("mt-auto flex flex-col gap-2 p-4", className)}
      {...props}
    />
  )
}

function SheetTitle({
  className,
  ...props
}: React.ComponentProps<typeof SheetPrimitive.DialogTitle>) {
  return (
    <SheetPrimitive.DialogTitle
      data-slot="sheet-title"
      className={cn("text-base leading-none font-semibold text-foreground", className)}
      {...props}
    />
  )
}

function SheetDescription({
  className,
  ...props
}: React.ComponentProps<typeof SheetPrimitive.DialogDescription>) {
  return (
    <SheetPrimitive.DialogDescription
      data-slot="sheet-description"
      className={cn("text-sm text-muted-foreground", className)}
      {...props}
    />
  )
}

export {
  Sheet,
  SheetTrigger,
  SheetClose,
  SheetContent,
  SheetHeader,
  SheetFooter,
  SheetTitle,
  SheetDescription,
}
