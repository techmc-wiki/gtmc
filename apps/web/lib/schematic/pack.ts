import type * as Nucleation from "nucleation"

type NucleationModule = typeof Nucleation
type ResourcePack = InstanceType<NucleationModule["ResourcePack"]>

const VANILLA_PACK = "/pack.zip"

let vanillaBytes: Promise<Uint8Array> | null = null
/** Parsed packs by the overlay ZIP drawn over vanilla; `null` is vanilla alone. */
const packs = new Map<Uint8Array | null, Promise<ResourcePack>>()

async function fetchVanilla(): Promise<Uint8Array> {
  const response = await fetch(VANILLA_PACK)
  if (!response.ok) {
    throw new Error(`Failed to fetch ${VANILLA_PACK}: ${response.status} ${response.statusText}`)
  }
  return new Uint8Array(await response.arrayBuffer())
}

function loadVanilla(): Promise<Uint8Array> {
  if (!vanillaBytes) {
    vanillaBytes = fetchVanilla()
    vanillaBytes.catch(() => {
      vanillaBytes = null
    })
  }
  return vanillaBytes
}

/** Nucleation types ZIP bytes as `number[]` but only copies them, so a typed array works as is. */
const zipBytes = (zip: Uint8Array) => zip as unknown as number[]

async function parsePack(nuc: NucleationModule, overlay: Uint8Array | null): Promise<ResourcePack> {
  const vanilla = await loadVanilla()
  if (!overlay) return nuc.ResourcePack.fromBytes(zipBytes(vanilla))
  const list = nuc.ResourcePackList.create()
  // Later packs win.
  list.add(zipBytes(vanilla))
  list.add(zipBytes(overlay))
  return nuc.ResourcePack.fromList(list)
}

/**
 * Vanilla textures with an optional overlay ZIP on top. All viewers on the page share one parsed
 * pack per overlay, so switching back and forth parses nothing again.
 */
export function getSharedResourcePack(
  nuc: NucleationModule,
  overlay: Uint8Array | null,
): Promise<ResourcePack> {
  let pack = packs.get(overlay)
  if (!pack) {
    pack = parsePack(nuc, overlay)
    packs.set(overlay, pack)
    pack.catch(() => packs.delete(overlay))
  }
  return pack
}
