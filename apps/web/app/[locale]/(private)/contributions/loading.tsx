import { PageSkeleton } from "@/components/layout/page-skeleton"
import { SegmentedBar } from "@/components/ui/loading-shell-primitives"
import { Card } from "@/components/ui/shadcn/card"

const cellClass = "flex min-w-0 flex-col px-4 py-6 sm:p-6 lg:p-8"

// Prerendered without a request, so the label covers both languages.
export default function ContributionsLoading() {
  return (
    <PageSkeleton label="正在加载我的贡献… / Loading my contributions…">
      <div className="border-foreground border-b-2 pb-6">
        <SegmentedBar opacity="high" className="h-9 w-56 md:h-12 md:w-80" />
      </div>
      <Card className="border-t-info flex flex-col gap-4 border-t-2 lg:flex-row lg:items-center lg:justify-between lg:gap-8">
        <div className="min-w-0 flex-1">
          <SegmentedBar opacity="high" className="h-7 w-56 max-w-full md:h-8" />
          <SegmentedBar opacity="low" className="mt-3 h-13 max-w-xl" />
        </div>
        <SegmentedBar opacity="high" className="h-11 w-full sm:w-56 lg:shrink-0" />
      </Card>
      <div>
        <div className="border-border border-b pb-2">
          <SegmentedBar opacity="high" className="h-7 w-56 max-w-full md:h-8" />
        </div>
        <div className="divide-border divide-y">
          {[0, 1, 2].map((row) => (
            <div key={row} className="space-y-3 py-4">
              <SegmentedBar opacity="medium" className="h-5 w-2/3" />
              <SegmentedBar opacity="low" className="h-4 w-1/3" />
            </div>
          ))}
        </div>
        <div className="border-border border-t pt-3">
          <SegmentedBar opacity="low" className="h-10 lg:h-5" />
        </div>
      </div>
      <Card className="grid p-0 sm:p-0 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <div className={`${cellClass} bg-info/10 border-b lg:min-h-72 lg:border-r`}>
          <SegmentedBar opacity="high" className="h-7 w-44 md:h-8" />
          <SegmentedBar opacity="low" className="mt-3 h-13 max-w-md" />
          <div className="mt-auto pt-6">
            <SegmentedBar opacity="high" className="h-11 w-full sm:h-13 sm:w-44" />
          </div>
        </div>
        <div className={`${cellClass} border-b`}>
          <SegmentedBar opacity="high" className="h-7 w-48 max-w-full md:h-8" />
          <SegmentedBar opacity="low" className="mt-3 h-6 w-64 max-w-full" />
          <div className="mt-auto space-y-3 pt-6">
            <div className="space-y-2">
              <SegmentedBar opacity="low" className="h-3.5 w-40" />
              <div className="flex flex-col gap-3 sm:flex-row">
                <SegmentedBar opacity="medium" className="h-12 sm:h-13 sm:flex-1" />
                <SegmentedBar opacity="medium" className="h-11 sm:h-13 sm:w-40" />
              </div>
            </div>
            <div className="flex h-11 items-center">
              <SegmentedBar opacity="low" className="h-5 w-48 max-w-full" />
            </div>
          </div>
        </div>
        <div className={`${cellClass} border-b lg:border-r lg:border-b-0`}>
          <SegmentedBar opacity="high" className="h-7 w-48 max-w-full md:h-8" />
          <SegmentedBar opacity="low" className="mt-3 hidden h-6 w-80 max-w-full sm:block" />
          <div className="divide-border mt-4 divide-y border-y">
            {[0, 1, 2].map((row) => (
              <div key={row} className="flex h-14 items-center">
                <SegmentedBar opacity="medium" className="h-5 w-full" />
              </div>
            ))}
          </div>
        </div>
        <div className={cellClass}>
          <SegmentedBar opacity="high" className="h-7 w-48 max-w-full md:h-8" />
          <SegmentedBar opacity="low" className="mt-3 h-13" />
          <div className="mt-auto flex flex-col gap-3 pt-6 sm:items-start">
            <SegmentedBar opacity="medium" className="h-11 w-full sm:h-13 sm:w-40" />
            <div className="flex h-11 items-center">
              <SegmentedBar opacity="low" className="h-5 w-56 max-w-full" />
            </div>
          </div>
        </div>
      </Card>
    </PageSkeleton>
  )
}
