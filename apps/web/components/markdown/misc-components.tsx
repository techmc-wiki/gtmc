import type { MarkdownComponentProps } from "@/lib/markdown/component-types"

export function UnorderedListComponent({ node: _node, ...props }: MarkdownComponentProps) {
  return (
    <ul
      className="border-border text-foreground mb-6 list-disc space-y-1.5 border-l pl-8 font-sans text-base/relaxed [&_p]:mb-2 [&_p:last-child]:mb-0"
      {...props}
    />
  )
}

export function OrderedListComponent({ node: _node, ...props }: MarkdownComponentProps) {
  return (
    <ol
      className="text-foreground mb-6 list-decimal space-y-1.5 pl-8 font-sans text-base/relaxed [&_p]:mb-2 [&_p:last-child]:mb-0"
      {...props}
    />
  )
}

export function SectionComponent({
  id,
  children,
  className,
  node: _node,
  ...props
}: MarkdownComponentProps) {
  if (id === "footnotes") {
    return (
      <aside
        className={
          className ?? "border-border text-muted-foreground mt-12 border-t pt-6 font-sans text-sm"
        }>
        <section id={id} className={className} {...props}>
          {children}
        </section>
      </aside>
    )
  }

  return (
    <section id={id} className={className} {...props}>
      {children}
    </section>
  )
}

export function BlockquoteComponent({ node: _node, ...props }: MarkdownComponentProps) {
  return (
    <blockquote
      className="border-border-strong bg-foreground/5 text-muted-foreground my-6 border-l-2 p-4 font-sans italic [&_p:last-child]:mb-0"
      {...props}
    />
  )
}

export function HrComponent() {
  return (
    <div className="my-10 flex items-center justify-center gap-3" aria-hidden="true">
      <span className="bg-foreground/25 h-px w-16" />
      <span className="text-muted-foreground rotate-45">
        <span className="border-border-strong block size-1.5 border" />
      </span>
      <span className="bg-foreground/25 h-px w-16" />
    </div>
  )
}

export function SupComponent({ node: _node, ...props }: MarkdownComponentProps) {
  return (
    <sup
      className="before:text-muted-foreground after:text-muted-foreground mx-0.5 cursor-pointer font-mono not-italic before:content-['{'] after:content-['}']"
      {...props}
    />
  )
}
