import { ArrowRight, User } from "lucide-react"

import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/shadcn/avatar"
import { Card } from "@/components/ui/shadcn/card"
import { Link } from "@/i18n/navigation"
import type { ResolvedPerson } from "@/lib/articles/people"
import { cn } from "@/lib/cn"

export interface AuthorGridItem {
  handle: string
  person: ResolvedPerson
  /** Localized footer readout (e.g. article count or repository stats). Full variant only. */
  footer?: string
}

/**
 * Author card grid. `compact` is the small preview grid used on the About page
 * (with a "view all" link into the index); `full` is the contributor index
 * grid with bio and footer readouts.
 */
export function AuthorGrid({
  authors,
  variant = "full",
  viewAllLabel,
  fallbackBio,
}: {
  authors: AuthorGridItem[]
  variant?: "compact" | "full"
  viewAllLabel?: string
  fallbackBio?: string
}) {
  const isCompact = variant === "compact"
  const gridClasses = isCompact
    ? "grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
    : "grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3"

  return (
    <>
      <div className={gridClasses}>
        {authors.map(({ handle, person, footer }) => (
          <Link
            key={handle}
            href={`/authors/${encodeURIComponent(handle)}`}
            className="group/link focus-visible:outline-foreground block focus-visible:outline-2 focus-visible:outline-offset-2">
            <Card
              className={cn("sm:p-4 transition-colors hover:border-ring", !isCompact && "h-full")}>
              <div className={isCompact ? "flex items-center gap-3" : "flex items-start gap-3"}>
                <div className={`shrink-0 ${isCompact ? "size-9" : "size-12"}`}>
                  <Avatar className="border-border-strong bg-foreground/10 ring-foreground/20 relative box-border flex aspect-square size-full items-center justify-center overflow-hidden border-2 p-1 ring-1">
                    {person.profile ? (
                      <AvatarImage
                        src={person.profile}
                        alt={person.name}
                        loading="lazy"
                        className="object-cover"
                      />
                    ) : (
                      <AvatarFallback className="text-muted-foreground bg-transparent">
                        <User aria-hidden="true" className={isCompact ? "size-4" : "size-5"} />
                      </AvatarFallback>
                    )}
                  </Avatar>
                </div>
                <div className={isCompact ? "min-w-0" : "min-w-0 flex-1"}>
                  <p className="text-foreground truncate text-sm font-medium">{person.name}</p>
                  <p className="text-muted-foreground truncate font-mono text-xs">@{handle}</p>
                  {!isCompact && (
                    <>
                      <p className="text-muted-foreground mt-1 line-clamp-2 text-xs/relaxed">
                        {person.description ?? fallbackBio}
                      </p>
                      {footer && (
                        <div className="text-muted-foreground mt-2 flex items-center justify-between gap-3 font-mono text-[0.625rem] tracking-[0.2em] uppercase">
                          <span className="truncate">{footer}</span>
                          <ArrowRight
                            aria-hidden="true"
                            className="text-muted-foreground group-hover/link:text-info size-3.5 shrink-0 transition-colors"
                          />
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
            </Card>
          </Link>
        ))}
      </div>
      {isCompact && viewAllLabel && (
        <Link
          href="/authors"
          className="group/link text-muted-foreground hover:text-foreground inline-flex items-center gap-1 font-mono text-xs tracking-widest uppercase transition-colors">
          {viewAllLabel}
          <ArrowRight
            aria-hidden="true"
            className="text-muted-foreground group-hover/link:text-info size-3.5 shrink-0 transition-colors"
          />
        </Link>
      )}
    </>
  )
}
