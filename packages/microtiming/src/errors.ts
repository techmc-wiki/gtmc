export type ErrorCode =
  | "E_INTERACTION_PATH"
  | "E_INTERACTION_MISSING"
  | "E_INTERACTION_JSON"
  | "E_INTERACTION_SCHEMA"
  | "E_PRESENTATION_ANCHOR"
  | "E_PRESENTATION_BOUNDS"
  | "E_UNKNOWN_NODE"
  | "E_UNKNOWN_ACTION"
  | "E_UNREACHABLE_NODE"
  | "E_ACTION_OUTSIDE"
  | "E_ACTION_TARGET"
  | "E_IMPORT_INPUT_LIMIT"
  | "E_IMPORT_FORMAT"
  | "E_IMPORT_COORDINATE"
  | "E_INITIAL_STATE_INCOMPLETE"
  | "E_UNSUPPORTED_MECHANISM"
  | "E_STATE_HASH_COLLISION"
  | "E_NODE_POLICY_CONFLICT"
  | "E_RANDOM_NEEDS_EXPLORE"
  | "E_TARGET_STATE_MISMATCH"
  | "E_DOOR_HALF_STATE_MISMATCH"
  | "E_GRAPH_NODE_LIMIT"
  | "E_GRAPH_EDGE_LIMIT"
  | "E_EDGE_TICK_LIMIT"
  | "E_GRAPH_TICK_LIMIT"
  | "E_TICK_WORK_LIMIT"
  | "E_VANILLA_UPDATE_LIMIT"
  | "E_GRAPH_BYTE_LIMIT"
  | "E_ENGINE_FAULT"

/** A build diagnostic. `details` carries JSON Pointers, NBT paths, positions, counts and limits. */
export class SimError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(`${code}: ${message}`)
  }
}

/** A `SimError` as plain data for `postMessage`; `message` drops the code prefix. */
export type SimFailure = { code: ErrorCode; message: string; details: Record<string, unknown> }

export function failureOf({ code, message, details }: SimError): SimFailure {
  return { code, message: message.slice(code.length + 2), details }
}
