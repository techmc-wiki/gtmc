import {
  ARTICLE_LOCALES,
  SOURCE_ARTICLE_LOCALE,
  type ArticleEntry,
  type ArticleLocale,
} from "@gtmc/preprocess/articles/types"
import type { NextAuthRequest } from "next-auth"
import createMiddleware from "next-intl/middleware"
import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server"

import { routing } from "@/i18n/routing"
import { decodeSlugPath, encodeSlug } from "@/lib/articles/slug-resolver"
import { ARTICLES_GITHUB_DEV_URL, githubDevArticleUrl } from "@/lib/articles/source"
import { auth } from "@/lib/auth"
import { isDevFixtureAuthEnabled, isLocalDevelopmentRequest } from "@/lib/auth/dev-fixture-config"
import { GLOSSARY_EDIT_URL } from "@/lib/glossary/source"

import articleManifest from "./data/manifest.json" with { type: "json" }

const articleEntriesBySlug = articleManifest as Record<string, ArticleEntry>
const localeAlternation = ARTICLE_LOCALES.join("|")
const articleLocalePathPattern = new RegExp(`^\\/(${localeAlternation})\\/articles(?:\\/(.*))?$`)
const markdownRewritePattern = new RegExp(`^\\/(${localeAlternation})\\/articles\\/(.+)$`)

function decodeArticlePath(path: string): string {
  try {
    return decodeSlugPath(path.split("/")).replace(/\.md$/i, "")
  } catch {
    return path
  }
}

function resolveCanonicalArticleSlug(entry: ArticleEntry, locale: ArticleLocale): string | null {
  if (!entry.isFolder) {
    return entry.availableLocales.includes(locale) ? entry.slug : null
  }

  if (entry.hasIntro && entry.availableLocales.includes(locale)) {
    return entry.slug
  }

  return null
}

function canonicalizeArticleRequest(req: NextRequest): Response | null {
  const match = articleLocalePathPattern.exec(req.nextUrl.pathname)
  if (!match) return null

  const [, requestedLocaleSegment, rawPath] = match
  const requestedLocale = requestedLocaleSegment as ArticleLocale
  const requestedSlug = rawPath ? decodeArticlePath(rawPath) : "preface"
  const entry = Object.hasOwn(articleEntriesBySlug, requestedSlug)
    ? articleEntriesBySlug[requestedSlug]
    : undefined
  if (!entry) return null

  const contentLocale = entry.availableLocales.includes(requestedLocale)
    ? requestedLocale
    : SOURCE_ARTICLE_LOCALE
  const canonicalSlug = resolveCanonicalArticleSlug(entry, contentLocale)
  if (!canonicalSlug) return null

  const canonicalPath = `/${contentLocale}/articles/${encodeSlug(canonicalSlug)}`
  if (req.nextUrl.pathname === canonicalPath) return null

  return Response.redirect(new URL(canonicalPath, getRequestOrigin(req)), 308)
}

const intlMiddleware = createMiddleware(routing)
const privateRoutes = ["/draft", "/glossary/edit", "/profile"]
const localePattern = new RegExp(`^\\/(${localeAlternation})(?=\\/|$)`)
// Prevent next-intl from redirecting /fr to /zh/fr.
const invalidLocalePrefixPattern = /^\/([a-z]{2}(?:-[a-z]{2})?)(?=\/|$)/i
const configuredLocales = new Set<string>(routing.locales)

function getRequestOrigin(req: NextRequest): string {
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host")
  if (!host) {
    return req.nextUrl.origin
  }

  const protocol = req.headers.get("x-forwarded-proto") ?? req.nextUrl.protocol.slice(0, -1)

  return `${protocol}://${host}`
}

function normalizeRedirectOrigin(req: NextRequest, response: Response): Response {
  const location = response.headers.get("location")
  if (!location) {
    return response
  }

  const requestOrigin = getRequestOrigin(req)

  try {
    const redirectUrl = new URL(location)
    const requestUrl = new URL(requestOrigin)

    redirectUrl.protocol = requestUrl.protocol
    redirectUrl.host = requestUrl.host
    response.headers.set("location", redirectUrl.toString())
  } catch {
    return response
  }

  return response
}

function isPrivateRequest(pathWithoutLocale: string): boolean {
  return privateRoutes.some(
    (route) => pathWithoutLocale === route || pathWithoutLocale.startsWith(`${route}/`),
  )
}

/**
 * Negotiate public article URLs before auth and i18n handling. Browsers receive
 * HTML; clients that include `text/markdown` are rewritten to the markdown API.
 */
function negotiateMarkdownRewrite(req: NextRequest): Response | null {
  const accept = req.headers.get("accept")
  if (!accept || !accept.includes("text/markdown")) {
    return null
  }

  const articleMatch = markdownRewritePattern.exec(req.nextUrl.pathname)
  if (!articleMatch) {
    return null
  }

  const rewriteUrl = req.nextUrl.clone()
  rewriteUrl.pathname = `/api/articles/${articleMatch[1]}/${articleMatch[2]}`
  return NextResponse.rewrite(rewriteUrl)
}

function handleIntlRequest(req: NextRequest): Response {
  const pathname = req.nextUrl.pathname

  const invalidMatch = pathname.match(invalidLocalePrefixPattern)
  const invalidSegment = invalidMatch?.[1]?.toLowerCase()
  if (invalidSegment && !configuredLocales.has(invalidSegment)) {
    const strippedPath = pathname.replace(`/${invalidMatch?.[1]}`, "") || "/"
    const redirectUrl = new URL(strippedPath, getRequestOrigin(req))
    return Response.redirect(redirectUrl, 308)
  }

  const response = normalizeRedirectOrigin(req, intlMiddleware(req))
  if (pathname === "/" && (response.status === 307 || response.status === 302)) {
    const location = response.headers.get("location")
    if (location) {
      const headers = new Headers(response.headers)
      return new Response(response.body, {
        status: 308,
        statusText: "Permanent Redirect",
        headers,
      })
    }
  }
  return response
}

const authenticatedProxy = auth((req: NextAuthRequest, event: NextFetchEvent) => {
  void event

  if (isDevFixtureAuthEnabled() && isLocalDevelopmentRequest(req) && !req.auth?.user) {
    const fixtureUrl = new URL("/api/auth/dev-fixture", getRequestOrigin(req))
    fixtureUrl.searchParams.set("callbackUrl", req.nextUrl.pathname + req.nextUrl.search)
    return Response.redirect(fixtureUrl)
  }

  const pathname = req.nextUrl.pathname
  const locale = pathname.match(localePattern)?.[1] ?? routing.defaultLocale

  if (!req.auth?.user) {
    const loginUrl = new URL(`/${locale}/login`, getRequestOrigin(req))
    loginUrl.searchParams.set("callbackUrl", pathname + req.nextUrl.search)
    return Response.redirect(loginUrl)
  }

  return handleIntlRequest(req)
})

export default function proxy(req: NextRequest, event: NextFetchEvent) {
  const canonicalArticleRedirect = canonicalizeArticleRequest(req)
  if (canonicalArticleRedirect) {
    return canonicalArticleRedirect
  }

  const markdownRewrite = negotiateMarkdownRewrite(req)
  if (markdownRewrite) {
    return markdownRewrite
  }

  const path = req.nextUrl.pathname.replace(localePattern, "") || "/"
  if (req.method === "GET" || req.method === "HEAD") {
    // Editor bookmarks aren't requests for a private draft.
    if (path === "/draft/new") {
      const files = req.nextUrl.searchParams.getAll("file")
      return Response.redirect(
        files.length === 1 ? githubDevArticleUrl(files[0]) : ARTICLES_GITHUB_DEV_URL,
        307,
      )
    }
    if (path === "/glossary/edit/new" && !process.env.DRAFT_BLOB_STORE_ID) {
      return Response.redirect(GLOSSARY_EDIT_URL, 307)
    }
  }

  if (isPrivateRequest(path) || (isDevFixtureAuthEnabled() && isLocalDevelopmentRequest(req))) {
    return authenticatedProxy(req, event)
  }

  return handleIntlRequest(req)
}

export const config = {
  matcher: ["/((?!api|_next|_vercel|opengraph-image|.*\\..*).*)"],
}
