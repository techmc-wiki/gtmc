import type { MarkdownComponentProps } from "@/lib/markdown/component-types"

export function TableComponent({ ...props }: MarkdownComponentProps) {
  return (
    <div className="custom-bottom-scrollbar border-border bg-background/50 my-6 w-full min-w-0 overflow-x-auto border backdrop-blur-sm">
      <table className="w-full min-w-150 border-collapse text-left font-mono text-sm" {...props} />
    </div>
  )
}

export function TableHead({ ...props }: MarkdownComponentProps) {
  return <thead className="border-border bg-foreground/10 border-b" {...props} />
}

export function TableHeaderCell({ ...props }: MarkdownComponentProps) {
  return (
    <th
      className="border-border text-muted-foreground border-r p-3 font-semibold whitespace-nowrap last:border-r-0"
      {...props}
    />
  )
}

export function TableDataCell({ ...props }: MarkdownComponentProps) {
  return (
    <td
      className="border-border text-muted-foreground border-t border-r p-3 last:border-r-0"
      {...props}
    />
  )
}
