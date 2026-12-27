"use client"

import { LiveSimulation } from "@/components/articles/microtiming-live-viewer"
import { useMicrotimingLive } from "@/components/articles/use-microtiming-live"
import { PlaygroundReport } from "@/components/microtiming/playground-report"
import type { LiveSource } from "@/lib/microtiming/live-source"

export default function PlaygroundLive({ source }: { source: LiveSource }) {
  const session = useMicrotimingLive(source)
  const cause = session.status.kind === "failed" ? session.status.cause : null

  return (
    <div className="min-w-0 space-y-6">
      {cause && <PlaygroundReport problem={"details" in cause ? cause : "worker"} />}
      <div className="overflow-x-auto">
        <div className="h-[clamp(28rem,72dvh,56rem)] min-w-[40rem]">
          <LiveSimulation source={source} session={session} expanded announceFailure={false} />
        </div>
      </div>
    </div>
  )
}
