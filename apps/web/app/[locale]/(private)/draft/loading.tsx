import { PageSkeleton } from "@/components/layout/page-skeleton"
import { SegmentedBar } from "@/components/ui/loading-shell-primitives"
import { Card } from "@/components/ui/shadcn/card"

export default function DraftLoading() {
  return (
    <PageSkeleton label="正在加载我的贡献 / Loading contributions">
      <div className="border-foreground border-b-2 pb-6">
        <SegmentedBar opacity="high" className="h-12 w-80 max-w-full" />
      </div>
      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_21rem]">
        <div className="space-y-6">
          <SegmentedBar opacity="high" className="h-7 w-52" />
          <SegmentedBar opacity="medium" className="h-10 w-4/5" />
          <SegmentedBar opacity="low" className="h-14 w-full" />
          <SegmentedBar opacity="medium" className="h-11 w-44" />
        </div>
        <Card className="space-y-4">
          <SegmentedBar opacity="high" className="h-7 w-44" />
          <SegmentedBar opacity="medium" className="h-11 w-full" />
          <SegmentedBar opacity="low" className="h-16 w-full" />
          <SegmentedBar opacity="medium" className="h-11 w-full" />
        </Card>
      </div>
    </PageSkeleton>
  )
}
