import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { parseArgs } from "node:util"

import { loadGraph } from "./graph/load"
import { expandedSidecar } from "./graph/sidecar-output"
import { compile, objectPath, SimError } from "./index"
import { buildTrace, buildTraceView, formatTraceJsonl, formatTraceText, type Track } from "./wire"

function runExplore(args: string[]) {
  const { values } = parseArgs({
    args,
    options: {
      blueprint: { type: "string" },
      interaction: { type: "string" },
      write: { type: "boolean" },
      fresh: { type: "boolean" },
      actions: { type: "string", multiple: true },
    },
  })
  if (!values.blueprint || !values.interaction) {
    console.error(
      "usage: cli.ts explore --blueprint <file> --interaction <file> [--write] [--fresh] [--actions <id,...>]",
    )
    process.exit(2)
  }
  const { graph, sidecar } = loadGraph(
    { blueprint: readFileSync(values.blueprint), sidecar: readFileSync(values.interaction) },
    {
      fresh: values.fresh,
      actions: values.actions?.flatMap((value) => value.split(",")),
    },
  )
  const output = expandedSidecar(graph, sidecar)
  if (values.write) writeFileSync(values.interaction, output)
  else process.stdout.write(output)
}

function runCompile() {
  const { values } = parseArgs({
    options: {
      blueprint: { type: "string" },
      interaction: { type: "string" },
      presentation: { type: "string" },
      out: { type: "string" },
      trace: { type: "string" },
      "trace-effective-only": { type: "boolean" },
      "trace-indexed-labels": { type: "boolean" },
      "trace-style": { type: "string" },
      "trace-mode": { type: "string" },
      lang: { type: "string" },
    },
  })
  const style = values["trace-style"]
  const mode = values["trace-mode"]
  const lang = values.lang
  if (
    !values.blueprint ||
    !values.interaction ||
    !values.out ||
    ((values["trace-effective-only"] ||
      values["trace-indexed-labels"] ||
      style !== undefined ||
      mode !== undefined ||
      lang !== undefined) &&
      !values.trace) ||
    (style !== undefined && style !== "tree" && style !== "indent") ||
    (mode !== undefined && mode !== "compact" && mode !== "full") ||
    (lang !== undefined && lang !== "zh" && lang !== "en")
  ) {
    console.error(
      "usage: cli.ts --blueprint <file> --interaction <file> --out <dir> [--presentation <file>] [--trace <dir> [--trace-style tree|indent] [--trace-mode compact|full] [--lang zh|en] [--trace-effective-only] [--trace-indexed-labels]]",
    )
    process.exit(2)
  }
  const traceStyle = style === "indent" ? "indent" : "tree"
  const traceMode = mode === "compact" || mode === "full" ? mode : undefined
  const traceLang = lang === "en" ? "en" : "zh"

  const publication = compile({
    blueprint: readFileSync(values.blueprint),
    sidecar: readFileSync(values.interaction),
    presentation: values.presentation ? readFileSync(values.presentation) : undefined,
  })
  for (const object of publication.objects.values()) {
    const file = path.join(values.out, objectPath(object))
    if (existsSync(file)) continue
    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(file, object.bytes)
  }
  // Stable entry point for loaders that only know the output directory.
  writeFileSync(
    path.join(values.out, "manifest.json"),
    publication.objects.get(publication.manifestRef.sha256)!.bytes,
  )
  if (values.trace) {
    const dir = values.trace
    const { manifest } = publication
    const actions = new Map<string, string>()
    for (const node of Object.values(manifest.nodes)) {
      if ("on" in node) {
        for (const [action, branch] of Object.entries(node.on)) actions.set(branch, action)
      }
    }
    mkdirSync(dir, { recursive: true })
    function writeTrace(name: string, track: Track) {
      const core = publication.cores.get(track.core.sha256)!
      const events = publication.events.get(track.events.sha256)!
      const indexedLabels = values["trace-indexed-labels"]
      const blockIndexes = indexedLabels ? manifest.blockIndexes : undefined
      const frames = buildTrace(core, events, {
        placementOffset: manifest.placementOffset,
        blockIndexes,
      })
      const view = buildTraceView(frames)
      const text = formatTraceText(view, {
        placementOffset: manifest.placementOffset,
        style: traceStyle,
        lang: traceLang,
        mode: traceMode,
        effectiveOnly: values["trace-effective-only"],
        indexedLabels,
      })
      writeFileSync(path.join(dir, `${name}.txt`), text)
      writeFileSync(path.join(dir, `${name}.jsonl`), formatTraceJsonl(frames))
      writeFileSync(path.join(dir, `${name}.view.json`), `${JSON.stringify(view, null, 2)}\n`)
    }
    for (const [id, branch] of Object.entries(manifest.branches)) {
      const name = `${actions.get(id) ?? "auto"}-${id}`
      if ("track" in branch) writeTrace(name, branch.track)
      else {
        writeTrace(`${name}-lower`, branch.doorTracks.lower)
        writeTrace(`${name}-upper`, branch.doorTracks.upper)
      }
    }
  }
  console.log(objectPath({ kind: "manifest", sha256: publication.manifestRef.sha256 }))
}

try {
  if (process.argv[2] === "explore") runExplore(process.argv.slice(3))
  else runCompile()
} catch (error) {
  if (!(error instanceof SimError)) throw error
  console.error(JSON.stringify({ code: error.code, message: error.message, ...error.details }))
  process.exit(1)
}
