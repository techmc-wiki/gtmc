import { cn } from "@/lib/cn"

/** Class names of the player chrome; the accordion panels add their own borders. */
export interface ViewerChrome {
  shell: string
  card: string
  stage: string
  overlay: string
}

export function chromeOf(filled: boolean): ViewerChrome {
  return {
    shell: cn("@container w-full", filled ? "bg-tech-bg flex h-full flex-col" : "my-8"),
    card: cn(
      "border-tech-line bg-surface-overlay flex w-full flex-col border",
      filled && "min-h-0 flex-1 overflow-hidden",
    ),
    stage: cn("@container min-w-0", filled && "flex h-full min-h-0 flex-col"),
    overlay: cn("relative", filled && "min-h-0 flex-1"),
  }
}
