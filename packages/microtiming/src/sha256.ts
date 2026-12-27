import { createHash } from "node:crypto"

/** Hex digest. `#sha256` resolves here outside browsers; keep `sha256.browser.ts` in step. */
export function sha256(data: string | Uint8Array): string {
  return createHash("sha256").update(data).digest("hex")
}
