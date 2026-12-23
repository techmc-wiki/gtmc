import type { PlaygroundProblem } from "@/lib/microtiming/playground"

export function playgroundAdvice(problem: PlaygroundProblem) {
  if (typeof problem === "string") return problem
  const { code, details } = problem
  if (code === "E_UNSUPPORTED_MECHANISM") return "unsupported"
  if (code === "E_IMPORT_INPUT_LIMIT") {
    if (details.pointer === "/bounds") return "domainLimit"
    switch (details.limit) {
      case 4 * 1024 * 1024:
        return "tooLarge"
      case 32 * 1024 * 1024:
        return "nbtLimit"
      case 128 * 1024:
        return "sidecarLimit"
      case 16:
      case 262_144:
      case 1_048_576:
        return "regionLimit"
      default:
        return "importLimit"
    }
  }
  if (code === "E_TICK_WORK_LIMIT") return "workLimit"
  if (code === "E_VANILLA_UPDATE_LIMIT") return "updateLimit"
  if (code === "E_GRAPH_BYTE_LIMIT") return "byteLimit"
  if (
    code === "E_GRAPH_NODE_LIMIT" ||
    code === "E_GRAPH_EDGE_LIMIT" ||
    code === "E_EDGE_TICK_LIMIT" ||
    code === "E_GRAPH_TICK_LIMIT"
  ) {
    return "limit"
  }
  if (
    code === "E_IMPORT_FORMAT" &&
    (details.nbtPath === ".MinecraftDataVersion" || details.nbtPath === ".Version")
  ) {
    return "version"
  }
  if (code === "E_ENGINE_FAULT") return "worker"
  return "invalid"
}
