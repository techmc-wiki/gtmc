import { sha256 as digest } from "@noble/hashes/sha2.js"
import { bytesToHex } from "@noble/hashes/utils.js"

const encoder = new TextEncoder()

/** The synchronous browser counterpart of `sha256.ts`; Web Crypto only hashes asynchronously. */
export function sha256(data: string | Uint8Array): string {
  return bytesToHex(digest(typeof data === "string" ? encoder.encode(data) : data))
}
