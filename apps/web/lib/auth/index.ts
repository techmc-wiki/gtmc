import NextAuth from "next-auth"
import GitHub from "next-auth/providers/github"
import { ProxyAgent, setGlobalDispatcher } from "undici"

import { DEV_FIXTURE_USER, isDevFixtureAuthEnabled } from "@/lib/auth/dev-fixture-config"

// Honor configured proxies for NextAuth's undici requests.
if (process.env.HTTPS_PROXY || process.env.http_proxy) {
  const proxyUrl = process.env.HTTPS_PROXY || process.env.http_proxy
  if (proxyUrl) {
    const dispatcher = new ProxyAgent(proxyUrl)
    setGlobalDispatcher(dispatcher)
    console.log(`[NextAuth] Global proxy dispatcher set to: ${proxyUrl}`)
  }
}

async function getGithubEmailVisibility(token: string): Promise<"private" | "public"> {
  if (!token) return "private"
  try {
    const response = await fetch("https://api.github.com/user/emails", {
      headers: { Authorization: `Bearer ${token}` },
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    })
    if (!response.ok) return "private"
    const emails: { primary: boolean; visibility: string | null }[] = await response.json()
    return emails.some((email) => email.primary && email.visibility === "public")
      ? "public"
      : "private"
  } catch {
    return "private"
  }
}

const authSecret =
  process.env.NEXTAUTH_SECRET ??
  (process.env.NODE_ENV === "development" ? "gtmc-local-dev-auth-secret" : undefined)

export const { handlers, auth } = NextAuth({
  secret: authSecret,
  providers: [
    GitHub({
      clientId: process.env.GITHUB_ID!,
      clientSecret: process.env.GITHUB_SECRET!,
    }),
  ],
  callbacks: {
    async jwt({ token, account, profile }) {
      if (account?.provider === "github") {
        token.sub = account.providerAccountId
        token.githubLogin = typeof profile?.login === "string" ? profile.login : null
        token.emailVisibility = await getGithubEmailVisibility(account.access_token || "")
      }

      if (
        !/^\d+$/.test(token.sub || "") &&
        !(isDevFixtureAuthEnabled() && token.sub === DEV_FIXTURE_USER.id)
      ) {
        return null
      }

      return token
    },
    async session({ session, token }) {
      if (session?.user) {
        session.user.id = token.sub ?? ""
        session.user.githubLogin = (token.githubLogin as string) ?? null
        session.user.emailVisibility = token.emailVisibility ?? "private"
      }
      return session
    },
    async redirect({ url, baseUrl }) {
      if (url.startsWith("/")) return `${baseUrl}${url}`
      else if (new URL(url).origin === baseUrl) return url
      return baseUrl
    },
  },
  pages: {
    signIn: "/login",
    error: "/login",
  },
  session: {
    strategy: "jwt",
  },
  // A deployed HTTPS AUTH_URL can front an HTTP local development server.
  useSecureCookies: process.env.NODE_ENV !== "development",
  trustHost: true,
  debug: process.env.NODE_ENV === "development",
})
