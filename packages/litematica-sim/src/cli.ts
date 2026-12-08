import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { parseArgs } from "node:util"

import { loadGraph } from "./graph/load"
import { expandedSidecar } from "./graph/sidecar-output"
import { compile, objectPath, SimError } from "./index"
import {
  buildTrace,
  buildTraceView,
  decodeCore,
  decodeEvents,
  formatTraceJsonl,
  formatTraceText,
  type Track,
} from "./wire"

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
      out: { type: "string" },
      trace: { type: "string" },
      "trace-effective-only": { type: "boolean" },
      "trace-indexed-labels": { type: "boolean" },
      "trace-style": { type: "string" },
      "trace-mode": { type: "string" },
    },
  })
  const style = values["trace-style"]
  const mode = values["trace-mode"]
  if (
    !values.blueprint ||
    !values.interaction ||
    !values.out ||
    ((values["trace-effective-only"] ||
      values["trace-indexed-labels"] ||
      style !== undefined ||
      mode !== undefined) &&
      !values.trace) ||
    (style !== undefined && style !== "tree" && style !== "indent") ||
    (mode !== undefined && mode !== "compact" && mode !== "full")
  ) {
    console.error(
      "usage: cli.ts --blueprint <file> --interaction <file> --out <dir> [--trace <dir> [--trace-style tree|indent] [--trace-mode compact|full] [--trace-effective-only] [--trace-indexed-labels]]",
    )
    process.exit(2)
  }
  const traceStyle = style
  const traceMode = mode

  const publication = compile({
    blueprint: readFileSync(values.blueprint),
    sidecar: readFileSync(values.interaction),
  })
  for (const object of publication.objects.values()) {
    const file = path.join(values.out, objectPath(object))
    if (existsSync(file)) continue
    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(file, object.bytes)
  }
  if (values.trace) {
    const dir = values.trace
    const { manifest, objects } = publication
    const decoder = new TextDecoder()
    const actions = new Map<string, string>()
    for (const node of Object.values(manifest.nodes)) {
      if ("on" in node) {
        for (const [action, branch] of Object.entries(node.on)) actions.set(branch, action)
      }
    }
    mkdirSync(dir, { recursive: true })
    function writeTrace(name: string, track: Track) {
      const core = decodeCore(
        JSON.parse(decoder.decode(objects.get(track.core.sha256)!.bytes)),
        track.durationGt,
      )
      const events = decodeEvents(
        JSON.parse(decoder.decode(objects.get(track.events.sha256)!.bytes)),
        track.durationGt,
      )
      const coordinates = { placementOffset: manifest.placementOffset }
      const indexedLabels = values["trace-indexed-labels"]
      const frames = buildTrace(core, events, {
        ...coordinates,
        blockIndexes: indexedLabels ? manifest.blockIndexes : undefined,
      })
      writeFileSync(
        path.join(dir, `${name}.txt`),
        formatTraceText(
          buildTraceView(frames, {
            ...coordinates,
            mode: traceMode,
            effectiveOnly: values["trace-effective-only"],
          }),
          { style: traceStyle, indexedLabels },
        ),
      )
      writeFileSync(path.join(dir, `${name}.jsonl`), formatTraceJsonl(frames))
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
