import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { parseArgs } from "node:util"

import { initSidecar } from "./graph/init"
import { loadGraph } from "./graph/load"
import { expandedSidecar } from "./graph/sidecar-output"
import { formatSummary } from "./graph/summary"
import { parseGraphSidecar } from "./import/sidecar"
import { compile, compileGraph, objectPath, SimError } from "./index"
import {
  buildTrace,
  formatTraceJsonl,
  formatTraceText,
  type TraceTextOptions,
  type Track,
} from "./wire"

function runInit(args: string[]) {
  const { values } = parseArgs({
    args,
    options: {
      blueprint: { type: "string" },
      out: { type: "string" },
      force: { type: "boolean" },
    },
  })
  const defaultOut = values.blueprint?.replace(/\.litematic$/i, ".interaction.json")
  const out = values.out ?? (defaultOut !== values.blueprint ? defaultOut : undefined)
  if (!values.blueprint || !out) {
    console.error("usage: cli.ts init --blueprint <file> [--out <file>] [--force]")
    process.exit(2)
  }
  if (!values.force && existsSync(out)) {
    console.error(`${out} exists; pass --force to overwrite`)
    process.exit(2)
  }
  const blueprint = readFileSync(values.blueprint)
  const result = initSidecar(blueprint)
  const sidecar = Buffer.from(result.sidecar)
  mkdirSync(path.dirname(out), { recursive: true })
  writeFileSync(out, sidecar)
  console.log(`wrote ${out}`)
  for (const { id, type, at, state } of result.actions) {
    console.log(`  ${id}  ${type}  (${at})  ${state.replace(/^minecraft:/, "")}`)
  }
  for (const { at, state, reason } of result.skipped) {
    console.log(`  skipped (${at}) ${state.replace(/^minecraft:/, "")}: ${reason}`)
  }
  try {
    const { graph } = loadGraph(blueprint, parseGraphSidecar(sidecar))
    console.log(`${graph.nodes.size} nodes, ${graph.edges.length} branches`)
  } catch (error) {
    if (error instanceof SimError) {
      console.error("interaction file kept; fix it, then run summary")
      if (JSON.stringify(error.details).includes("burnout")) {
        console.error(
          'hint: torches burn out here; consider "rules": { "redstoneTorchNoBurnout": true }',
        )
      }
    }
    throw error
  }
}

function runSummary(args: string[]) {
  const { values } = parseArgs({
    args,
    options: {
      blueprint: { type: "string" },
      interaction: { type: "string" },
    },
  })
  if (!values.blueprint || !values.interaction) {
    console.error("usage: cli.ts summary --blueprint <file> --interaction <file>")
    process.exit(2)
  }
  const sidecar = parseGraphSidecar(readFileSync(values.interaction))
  const { graph } = loadGraph(readFileSync(values.blueprint), sidecar)
  process.stdout.write(formatSummary(graph))
}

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
  const sidecar = parseGraphSidecar(readFileSync(values.interaction), {
    fresh: values.fresh,
    actions: values.actions?.flatMap((value) => value.split(",")),
  })
  const { graph } = loadGraph(readFileSync(values.blueprint), sidecar)
  const output = expandedSidecar(graph, sidecar)
  if (values.write) writeFileSync(values.interaction, output)
  else process.stdout.write(output)
}

function published<T>(objects: ReadonlyMap<string, T>, key: string): T {
  const object = objects.get(key)
  if (object === undefined) throw new Error(`Missing published object: ${key}`)
  return object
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
  const traceOptions: TraceTextOptions = {
    style,
    mode,
    lang,
    effectiveOnly: values["trace-effective-only"],
    indexedLabels: values["trace-indexed-labels"],
  }

  const input = {
    blueprint: readFileSync(values.blueprint),
    sidecar: readFileSync(values.interaction),
    presentation: values.presentation ? readFileSync(values.presentation) : undefined,
  }
  const graphPublication = values.trace
    ? compileGraph(input, parseGraphSidecar(input.sidecar))
    : undefined
  const publication = graphPublication ?? compile(input)
  for (const object of publication.objects.values()) {
    const file = path.join(values.out, objectPath(object))
    if (existsSync(file)) continue
    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(file, object.bytes)
  }
  if (values.trace && graphPublication) {
    const dir = values.trace
    const { manifest, cores, events, views } = graphPublication
    const actions = new Map<string, string>()
    for (const node of Object.values(manifest.nodes)) {
      if ("on" in node) {
        for (const [action, branch] of Object.entries(node.on)) actions.set(branch, action)
      }
    }
    mkdirSync(dir, { recursive: true })
    function writeTrace(name: string, track: Track) {
      const coords = { placementOffset: manifest.placementOffset }
      const frames = buildTrace(
        published(cores, track.core.sha256),
        published(events, track.events.sha256),
        { ...coords, blockIndexes: traceOptions.indexedLabels ? manifest.blockIndexes : undefined },
      )
      const view = published(views, track.view.sha256)
      const text = formatTraceText(view, { ...coords, ...traceOptions })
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
  else if (process.argv[2] === "init") runInit(process.argv.slice(3))
  else if (process.argv[2] === "summary") runSummary(process.argv.slice(3))
  else runCompile()
} catch (error) {
  if (!(error instanceof SimError)) throw error
  console.error(JSON.stringify({ code: error.code, message: error.message, ...error.details }))
  process.exit(1)
}
