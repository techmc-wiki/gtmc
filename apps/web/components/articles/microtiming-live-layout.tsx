"use client"

import type { Dispatch, ReactNode, RefObject, SetStateAction } from "react"
import type { PanelImperativeHandle } from "react-resizable-panels"

import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/shadcn/resizable"
import { cn } from "@/lib/cn"

import type { ViewerChrome } from "./microtiming-chrome"
import { PlayerPanel } from "./microtiming-panel"
import { TraceRail } from "./microtiming-ponder-viewer"

interface LiveExpandedLayoutProps {
  chrome: ViewerChrome
  setShell: Dispatch<SetStateAction<HTMLDivElement | null>>
  sceneTitle: string
  stage: ReactNode
  transport: ReactNode
  status: ReactNode
  queuePanel: ReactNode
  tracePanel: ReactNode
  eventMode: boolean
  traceOpen: boolean
  onTraceOpenChange: (open: boolean) => void
  tracePanelRef: RefObject<PanelImperativeHandle | null>
  traceTitle: string
  resizeLabel: string
  expandLabel: string
}

/** The fullscreen workspace: scene column beside the trace column. */
export function LiveExpandedLayout({
  chrome,
  setShell,
  sceneTitle,
  stage,
  transport,
  status,
  queuePanel,
  tracePanel,
  eventMode,
  traceOpen,
  onTraceOpenChange,
  tracePanelRef,
  traceTitle,
  resizeLabel,
  expandLabel,
}: LiveExpandedLayoutProps) {
  return (
    <div ref={setShell} className={chrome.shell}>
      <div className={chrome.card}>
        <ResizablePanelGroup orientation="horizontal" className="flex min-h-0 flex-1">
          <ResizablePanel minSize="22rem" className="min-w-0">
            <div className="flex h-full min-h-0 flex-col">
              <PlayerPanel
                title={sceneTitle}
                defaultOpen
                className="flex min-h-0 flex-col data-[open=true]:min-h-64 data-[open=true]:flex-1">
                <div className={chrome.stage}>{stage}</div>
              </PlayerPanel>
              {transport}
              {status}
            </div>
          </ResizablePanel>
          <ResizableHandle withHandle aria-label={resizeLabel} />
          <ResizablePanel
            panelRef={tracePanelRef}
            collapsible
            collapsedSize="2.5rem"
            defaultSize={352}
            minSize="14rem"
            maxSize="45%"
            groupResizeBehavior="preserve-pixel-size"
            onResize={(size) => onTraceOpenChange(size.inPixels > 60)}
            className="min-w-0">
            {traceOpen ? (
              <div className="flex h-full min-h-0 flex-col">
                {eventMode ? queuePanel : null}
                {tracePanel}
              </div>
            ) : (
              <TraceRail
                title={traceTitle}
                expand={expandLabel}
                onOpen={() => onTraceOpenChange(true)}
              />
            )}
          </ResizablePanel>
        </ResizablePanelGroup>
      </div>
    </div>
  )
}

interface LiveInlineLayoutProps {
  chrome: ViewerChrome
  stage: ReactNode
  transport: ReactNode
  status: ReactNode
  queuePanel: ReactNode
  tracePanel: ReactNode
  noEvents: ReactNode
  eventMode: boolean
  hasEvent: boolean
}

/** The in-article stack: stage, transport, status, then the trace panels. */
export function LiveInlineLayout({
  chrome,
  stage,
  transport,
  status,
  queuePanel,
  tracePanel,
  noEvents,
  eventMode,
  hasEvent,
}: LiveInlineLayoutProps) {
  return (
    <div className={cn(chrome.card, "my-8")}>
      <div className="flex min-w-0 flex-col">
        {stage}
        {transport}
        {status}
      </div>
      {eventMode ? (
        <div className="border-tech-line border-t">
          {hasEvent ? (
            <>
              {queuePanel}
              {tracePanel}
            </>
          ) : (
            noEvents
          )}
        </div>
      ) : null}
    </div>
  )
}
