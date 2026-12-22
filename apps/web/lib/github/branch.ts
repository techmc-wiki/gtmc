import { getOctokit, type RepoTarget } from "./repos"

interface FileSnapshot {
  content: string
  sha?: string
}

export async function getBranchHeadSha(
  token: string | undefined,
  repo: RepoTarget,
  branch: string,
) {
  const octokit = getOctokit(token)
  const { data } = await octokit.git.getRef({
    owner: repo.owner,
    repo: repo.name,
    ref: `heads/${branch}`,
  })

  return data.object.sha
}

export async function getFileSnapshot(
  filePath: string,
  ref: string,
  token: string | undefined,
  repo: RepoTarget,
) {
  const octokit = getOctokit(token)

  try {
    const { data } = await octokit.repos.getContent({
      owner: repo.owner,
      repo: repo.name,
      path: filePath,
      ref,
    })

    if (Array.isArray(data) || data.type !== "file") {
      return null
    }

    return {
      content: Buffer.from(data.content, "base64").toString("utf-8"),
      sha: data.sha,
    } satisfies FileSnapshot
  } catch (error) {
    console.error("[github:getFileSnapshot]", {
      filePath,
      ref: ref.slice(0, 7),
      status: "github-api-error",
      operation: "repos.getContent",
      error:
        error instanceof Error
          ? { name: error.name, message: error.message, stack: error.stack }
          : error,
    })
    return null
  }
}

export async function upsertFileOnBranch({
  authorEmail,
  authorName,
  branchName,
  content,
  filePath,
  message,
  token,
  repo,
}: {
  authorEmail: string
  authorName: string
  branchName: string
  content: string
  filePath: string
  message: string
  token?: string
  repo: RepoTarget
}) {
  const octokit = getOctokit(token)
  const snapshot = await getFileSnapshot(filePath, branchName, token, repo)

  await octokit.repos.createOrUpdateFileContents({
    owner: repo.owner,
    repo: repo.name,
    path: filePath,
    message,
    content: Buffer.from(content).toString("base64"),
    branch: branchName,
    sha: snapshot?.sha,
    author: { name: authorName, email: authorEmail },
  })
}
