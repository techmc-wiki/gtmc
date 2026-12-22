import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { Suspense } from "react"

import { ARTICLES_GITHUB_DEV_URL, githubDevArticleUrl } from "@/lib/articles/github-dev"

export const metadata: Metadata = {
  robots: { index: false, follow: false },
}

type NewDraftProps = {
  searchParams: Promise<{ file?: string | string[] }>
}

export default function NewDraftPage({ searchParams }: NewDraftProps) {
  return (
    <Suspense fallback={null}>
      <RedirectToGitHubDev searchParams={searchParams} />
    </Suspense>
  )
}

async function RedirectToGitHubDev({ searchParams }: NewDraftProps) {
  const { file } = await searchParams
  return redirect(typeof file === "string" ? githubDevArticleUrl(file) : ARTICLES_GITHUB_DEV_URL)
}
