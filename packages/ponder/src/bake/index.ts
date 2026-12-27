import { Buffer } from "node:buffer"

import { BlockState, Identifier, ItemStack } from "deepslate/core"
import { type BlockModelElement, Cull, ItemRenderer } from "deepslate/render"
import { unzipSync } from "fflate"
import sharp from "sharp"

import {
  createPonderResources,
  type PonderResources,
  type PonderResourcesJson,
} from "../assets/resources"
import { getSpecialMesh } from "../special-mesh"
import type { BlockInfo } from "../world/block-state"

const ASSET_PREFIX = "assets/minecraft/"
const ATLAS_WIDTHS = [1024, 2048, 4096]
const MAX_ATLAS_HEIGHT = 4096
const MISSING_SIZE = 16
const DECODE_BATCH_SIZE = 16
const BLOCK_FACES = ["down", "up", "north", "south", "west", "east"] as const
const TRANSLUCENT =
  /^(?:water|ice|frosted_ice|slime_block|honey_block|nether_portal|tinted_glass)$|_stained_glass(?:_pane)?$/
const SELF_CULLING =
  /^(?:glass|tinted_glass|ice|frosted_ice|slime_block|honey_block|powder_snow|water|lava)$|_stained_glass$/
const NON_OPAQUE =
  /^(?:spawner|trial_spawner|vault|barrier|mangrove_roots|chorus_flower|water|lava)$|(?:glass|_leaves|copper_grate)$/
const ATLAS_TEXTURE = /^minecraft:(?:block|item|particle|entity\/banner)\//

interface ModelVariant {
  model: string
}

type Variant = ModelVariant | ModelVariant[]

interface BlockStateJson {
  variants?: Record<string, Variant>
  multipart?: { apply: Variant }[]
}

interface ModelJson {
  parent?: string
  elements?: BlockModelElement[]
  textures?: Record<string, string | { sprite: string }>
}

interface ModelDetails {
  fullCube: boolean
  parent?: ModelDetails
  textures?: ModelJson["textures"]
}

interface Texture {
  id: string
  pixels: Buffer
  width: number
  height: number
  x: number
  y: number
}

function readJson(bytes: Uint8Array): unknown {
  return JSON.parse(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("utf8"))
}

function collectAssets(pack: Record<string, Uint8Array>) {
  const blockstates: Record<string, BlockStateJson> = {}
  const models: Record<string, ModelJson> = {}
  const items: Record<string, unknown> = {}
  const particles: Record<string, string[]> = {}
  const texturePaths: string[] = []

  for (const path in pack) {
    if (!path.startsWith(ASSET_PREFIX)) continue
    const kindEnd = path.indexOf("/", ASSET_PREFIX.length)
    const kind = path.slice(ASSET_PREFIX.length, kindEnd)
    if (kind === "textures" && path.endsWith(".png")) {
      texturePaths.push(path)
      continue
    }
    if (!path.endsWith(".json")) continue
    const id = `minecraft:${path.slice(kindEnd + 1, -5)}`
    switch (kind) {
      case "blockstates":
        blockstates[id] = readJson(pack[path]) as BlockStateJson
        break
      case "models":
        models[id] = readJson(pack[path]) as ModelJson
        break
      case "items": {
        const item = readJson(pack[path])
        if (!item || typeof item !== "object" || !("model" in item)) {
          throw new Error(`Missing item model in ${path}`)
        }
        items[id] = item.model
        break
      }
      case "particles": {
        const { textures } = readJson(pack[path]) as { textures: string[] }
        particles[id] = textures.map((texture) =>
          Identifier.parse(texture).withPrefix("particle/").toString(),
        )
        break
      }
    }
  }

  return { blockstates, models, items, particles, texturePaths }
}

function isFullCube({ from, to, faces }: BlockModelElement): boolean {
  return (
    from.length === 3 &&
    from.every((value) => value === 0) &&
    to.length === 3 &&
    to.every((value) => value === 16) &&
    BLOCK_FACES.every((face) => Boolean(faces?.[face]?.texture))
  )
}

function createModelLookup(models: Record<string, ModelJson>) {
  const empty: ModelDetails = { fullCube: false }
  const cache = new Map<string, ModelDetails>()
  const visiting = new Set<string>()

  function getModel(rawId: string): ModelDetails {
    const id = Identifier.parse(rawId).toString()
    const cached = cache.get(id)
    if (cached) return cached
    const model = models[id]
    if (!model || visiting.has(id)) return empty
    visiting.add(id)
    const parent = model.parent ? getModel(model.parent) : empty
    const details: ModelDetails = {
      parent,
      textures: model.textures,
      fullCube: model.elements?.some(isFullCube) ?? parent.fullCube,
    }
    visiting.delete(id)
    cache.set(id, details)
    return details
  }

  return getModel
}

function getDefaultVariant(
  state: BlockStateJson | undefined,
  defaults: BlockInfo["defaults"],
): ModelVariant | undefined {
  let variant: Variant | undefined
  if (state?.variants) {
    for (const [key, value] of Object.entries(state.variants)) {
      if (
        key === "" ||
        key.split(",").every((part) => {
          const [property, expected] = part.split("=")
          return defaults[property] === expected
        })
      ) {
        variant = value
        break
      }
    }
  } else {
    variant = state?.multipart?.[0]?.apply
  }
  return Array.isArray(variant) ? variant[0] : variant
}

function findTexture(model: ModelDetails, key: string): string | undefined {
  for (let current: ModelDetails | undefined = model; current; current = current.parent) {
    const value = current.textures?.[key]
    if (value !== undefined) return typeof value === "string" ? value : value.sprite
  }
  return undefined
}

function getParticleTexture(model: ModelDetails): string | null {
  let texture = findTexture(model, "particle")
  if (texture?.startsWith("#")) {
    const seen = new Set<string>()
    while (texture?.startsWith("#")) {
      const key = texture.slice(1)
      if (seen.has(key)) return null
      seen.add(key)
      texture = findTexture(model, key)
    }
  }
  return texture ? Identifier.parse(texture).toString() : null
}

function buildBlockInfo(
  blockData: unknown,
  blockstates: Record<string, BlockStateJson>,
  models: Record<string, ModelJson>,
): Record<string, BlockInfo> {
  if (!blockData || typeof blockData !== "object" || Array.isArray(blockData)) {
    throw new Error("Invalid Ponder block data")
  }

  const blocks: Record<string, BlockInfo> = {}
  const getModel = createModelLookup(models)
  const entries = blockData as Record<string, [BlockInfo["properties"], BlockInfo["defaults"]]>
  for (const [name, [properties, defaults]] of Object.entries(entries)) {
    const id = `minecraft:${name}`
    const state = blockstates[id]
    const semiTransparent = TRANSLUCENT.test(name)
    let opaque = false
    if (state && !semiTransparent && !NON_OPAQUE.test(name)) {
      const variants = state.variants
        ? Object.values(state.variants)
        : state.multipart?.map(({ apply }) => apply)
      opaque =
        variants !== undefined &&
        variants.length > 0 &&
        variants.every((variant) =>
          Array.isArray(variant)
            ? variant.length > 0 && variant.every(({ model }) => getModel(model).fullCube)
            : getModel(variant.model).fullCube,
        )
    }
    const defaultVariant = getDefaultVariant(state, defaults)
    blocks[id] = {
      properties,
      defaults,
      particleTexture: defaultVariant ? getParticleTexture(getModel(defaultVariant.model)) : null,
      flags: { opaque, semiTransparent, selfCulling: SELF_CULLING.test(name) },
    }
  }
  return blocks
}

function recordTextures(json: PonderResourcesJson): Set<string> {
  const recorded = new Set<string>()
  const recorder: PonderResources = {
    ...createPonderResources(json),
    getTextureUV(id) {
      recorded.add(id.toString())
      return [0, 0, 1, 1]
    },
  }
  const cull = Cull.none()
  for (const [id, { defaults }] of Object.entries(json.blocks)) {
    getSpecialMesh(new BlockState(id, defaults), undefined, recorder, cull)
  }
  for (const id in json.items) {
    try {
      ItemRenderer.getItemMesh(new ItemStack(Identifier.parse(id), 1), recorder, {
        display_context: "gui",
      })
    } catch {
      // Some item models need components or context that the atlas recorder does not have.
    }
  }
  return recorded
}

async function decodeTexture(
  pack: Record<string, Uint8Array>,
  path: string,
  id: string,
): Promise<Texture> {
  const metadata = pack[`${path}.mcmeta`]
  const metadataJson = metadata ? (readJson(metadata) as { animation?: { height?: number } }) : null
  const animation = metadataJson?.animation
  const { data, info } = await sharp(pack[path])
    .toColourspace("srgb")
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  const height = animation ? Math.min(info.height, animation.height ?? info.width) : info.height
  return { id, width: info.width, height, pixels: data, x: 0, y: 0 }
}

async function decodeTextures(
  pack: Record<string, Uint8Array>,
  paths: string[],
  recorded: Set<string>,
): Promise<Texture[]> {
  const textures: Texture[] = []
  const batch: Promise<Texture>[] = []
  for (const path of paths) {
    const id = `minecraft:${path.slice(ASSET_PREFIX.length + "textures/".length, -4)}`
    if (!ATLAS_TEXTURE.test(id) && !recorded.has(id)) continue
    batch.push(decodeTexture(pack, path, id))
    if (batch.length === DECODE_BATCH_SIZE) {
      textures.push(...(await Promise.all(batch)))
      batch.length = 0
    }
  }
  textures.push(...(await Promise.all(batch)))
  return textures
}

function packShelves(textures: Texture[], width: number): number | null {
  let x = MISSING_SIZE
  let y = 0
  let shelfHeight = MISSING_SIZE
  for (const texture of textures) {
    if (texture.width > width) return null
    if (x + texture.width > width) {
      y += shelfHeight
      x = 0
      shelfHeight = 0
    }
    shelfHeight = Math.max(shelfHeight, texture.height)
    if (y + shelfHeight > MAX_ATLAS_HEIGHT) return null
    texture.x = x
    texture.y = y
    x += texture.width
  }
  return 2 ** Math.ceil(Math.log2(y + shelfHeight))
}

async function buildAtlas(decoded: Texture[], json: PonderResourcesJson): Promise<Buffer> {
  decoded.sort((a, b) => b.height - a.height || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  for (const width of ATLAS_WIDTHS) {
    const height = packShelves(decoded, width)
    if (height === null) continue
    const raw = Buffer.alloc(width * height * 4)
    for (let y = 0; y < MISSING_SIZE; y++) {
      for (let x = 0; x < MISSING_SIZE; x++) {
        const rgba = x < 8 === y < 8 ? 0xf800f8ff : 0x000000ff
        raw.writeUInt32BE(rgba, (y * width + x) * 4)
      }
    }
    for (const texture of decoded) {
      const { x, y, width: w, height: h, pixels, id } = texture
      const rowBytes = w * 4
      for (let row = 0; row < h; row++) {
        pixels.copy(raw, ((y + row) * width + x) * 4, row * rowBytes, (row + 1) * rowBytes)
      }
      json.textures[id] = [x / width, y / height, (x + w) / width, (y + h) / height]
    }
    json.atlas = { width, height }
    return sharp(raw, { raw: { width, height, channels: 4 } })
      .png({ compressionLevel: 9 })
      .toBuffer()
  }
  throw new Error("Ponder atlas exceeds 4096x4096")
}

export async function bakePonderResources({
  packZip,
  blockData,
}: {
  packZip: Uint8Array
  blockData: unknown
}): Promise<{ atlasPng: Buffer; resources: PonderResourcesJson }> {
  const pack = unzipSync(packZip)
  const { blockstates, models, items, particles, texturePaths } = collectAssets(pack)
  const resources: PonderResourcesJson = {
    version: 1,
    atlas: { width: MISSING_SIZE, height: MISSING_SIZE },
    textures: {},
    blockstates,
    models,
    items,
    blocks: buildBlockInfo(blockData, blockstates, models),
    particles,
  }
  const recorded = recordTextures(resources)
  const decoded = await decodeTextures(pack, texturePaths, recorded)
  const atlasPng = await buildAtlas(decoded, resources)
  return { atlasPng, resources }
}
