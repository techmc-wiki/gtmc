import { posix as path } from "node:path"

import { strToU8, Zip, ZipDeflate, ZipPassThrough } from "fflate"

import { parseImageRefs, rewriteImageUrls } from "@/lib/drafts/markdown"
import { downloadDraftAsset, draftAssetPrefix } from "@/lib/drafts/storage"
import type { ArticleDraft } from "@/lib/drafts/store"

function safeSegment(value: string) {
  const name = value
    .normalize("NFC")
    .replaceAll(/[\p{Cc}:*?"<>|]/gu, "_")
    .trim()
    .replace(/[. ]+$/, "")
  if (/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)|^\.git$|^__proto__$/i.test(name)) {
    return `_${name}`
  }
  return name
}

// Files and directories share a namespace, including on case-insensitive filesystems.
function archivePaths() {
  const taken = new Set<string>()
  const directories = new Map<string, string>()
  const nextSuffix = new Map<string, number>()

  function reserve(requested: string) {
    const key = requested.toLowerCase()
    let candidate = requested
    if (taken.has(key)) {
      const ext =
        requested.match(/\.(?:(?:zh|en)\.md|(?:interaction|presentation)\.json)$/i)?.[0] ??
        path.extname(requested)
      const stem = requested.slice(0, requested.length - ext.length)
      let suffix = nextSuffix.get(key) ?? 2
      do {
        candidate = `${stem}-${suffix++}${ext}`
      } while (taken.has(candidate.toLowerCase()))
      nextSuffix.set(key, suffix)
    }
    taken.add(candidate.toLowerCase())
    return candidate
  }

  return (requested: string, parent = "") => {
    const segments = requested.replaceAll("\\", "/").split("/")
    const filename = safeSegment(segments.pop()!) || "untitled.md"
    for (const segment of segments) {
      const name = safeSegment(segment)
      if (!name) continue
      const key = (parent + name).toLowerCase()
      let folder = directories.get(key)
      if (!folder) {
        folder = `${reserve(parent + name)}/`
        directories.set(key, folder)
      }
      parent = folder
    }
    return reserve(parent + filename)
  }
}

const PRIVATE_ASSET = "/api/draft-assets/"
// Other references include Markdown links and definitions, HTML attributes and banner metadata.
const OTHER_ASSET_URL =
  /(^|[\s"'<(])((?:https?:\/\/[^/\s"'<>]+)?\/api\/draft-assets\/[^\s"'<>)`]+)/gm

export async function exportArticleDraft(draft: ArticleDraft, origin: string) {
  const prefix = draftAssetPrefix(draft.authorId, draft.id)
  const allocate = archivePaths()
  const assets = new Map<string, string>()
  // Reserve named files before allocating names for unsaved files and uploads.
  const files = draft.files.map(({ filePath, content }) => ({
    name: filePath.trim() ? allocate(filePath) : "",
    content,
  }))
  for (const file of files) {
    if (!file.name) file.name = allocate("untitled.md")
  }

  for (const file of files) {
    if (!file.content.includes(PRIVATE_ASSET)) continue
    const directory = file.name.slice(0, file.name.lastIndexOf("/") + 1)
    function localUrl(url: string) {
      const local = url.startsWith(`${origin}/`) ? url.slice(origin.length) : url
      if (!local.startsWith(PRIVATE_ASSET)) return url
      const [pathname] = local.split(/[?#]/, 1)
      if (!pathname.startsWith(`/api/${prefix}`)) {
        throw new Error("Asset belongs to another draft")
      }
      const filename = decodeURIComponent(pathname.slice(`/api/${prefix}`.length))
      if (!filename || filename === "." || filename === ".." || /[/\\%\p{Cc}]/u.test(filename)) {
        throw new Error("Invalid draft asset filename")
      }
      const storagePath = prefix + filename
      let target = assets.get(storagePath)
      if (!target) {
        target = allocate(`img/${filename.replace(/^[a-f0-9-]{36}-/i, "")}`, directory)
        assets.set(storagePath, target)
      }
      const relative = path.relative(directory || ".", target)
      // encodeURIComponent leaves parentheses and apostrophes unescaped. They
      // can terminate Markdown destinations and quoted HTML attributes.
      const encoded = relative
        .split("/")
        .map(encodeURIComponent)
        .join("/")
        .replaceAll("(", "%28")
        .replaceAll(")", "%29")
        .replaceAll("'", "%27")
      return encoded + local.slice(pathname.length)
    }

    const replacements = new Map<string, string>()
    for (const { url } of parseImageRefs(file.content, "api/draft-assets")) {
      const target = localUrl(url)
      if (target !== url) replacements.set(url, target)
    }
    file.content = rewriteImageUrls(file.content, replacements).replaceAll(
      OTHER_ASSET_URL,
      (_, before: string, url: string) => before + localUrl(url),
    )
  }

  // Resolve every private blob before sending a successful response. A missing
  // upload must not leave the author with a plausible but incomplete archive.
  if (files.length + assets.size > 65_535) throw new Error("Too many files for ZIP32")
  const images: { name: string; bytes: Uint8Array }[] = []
  const pending = [...assets]
  const batchSize = 4
  for (let i = 0; i < pending.length; i += batchSize) {
    const batch = await Promise.all(
      pending.slice(i, i + batchSize).map(async ([key, name]) => ({
        name,
        bytes: await downloadDraftAsset(key),
      })),
    )
    images.push(...batch)
  }
  return new ReadableStream<Uint8Array>({
    start(controller) {
      const archive = new Zip((error, chunk, final) => {
        if (error) throw error
        controller.enqueue(chunk)
        if (final) controller.close()
      })
      for (const file of files) {
        const entry = new ZipDeflate(file.name)
        archive.add(entry)
        entry.push(strToU8(file.content), true)
      }
      for (const image of images) {
        const entry = new ZipPassThrough(image.name)
        archive.add(entry)
        entry.push(image.bytes, true)
      }
      archive.end()
    },
  })
}
