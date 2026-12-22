import { ARTICLES_REPO, getOctokit } from "@/lib/github/repos"

export async function getArticlePullRequest(prNumber: number, token?: string) {
  const { data } = await getOctokit(token).pulls.get({
    owner: ARTICLES_REPO.owner,
    repo: ARTICLES_REPO.name,
    pull_number: prNumber,
  })
  return data
}
