import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { parseArgs } from "node:util"

import { compile, objectPath, SimError } from "./index"

// Usage: vpx packages/litematica-sim/src/cli.ts --blueprint a.litematic --interaction a.interaction.json --out dir
const { values } = parseArgs({
  options: {
    blueprint: { type: "string" },
    interaction: { type: "string" },
    out: { type: "string" },
  },
})
if (!values.blueprint || !values.interaction || !values.out) {
  console.error("usage: cli.ts --blueprint <file> --interaction <file> --out <dir>")
  process.exit(2)
}

try {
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
  console.log(objectPath({ kind: "manifest", sha256: publication.manifestRef.sha256 }))
} catch (error) {
  if (!(error instanceof SimError)) throw error
  console.error(JSON.stringify({ code: error.code, message: error.message, ...error.details }))
  process.exit(1)
}
