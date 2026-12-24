import { BlockState, Identifier } from "deepslate/core"
import type { NbtCompound } from "deepslate/nbt"
import { type Cull, type Mesh, SpecialRenderers, type TextureAtlasProvider } from "deepslate/render"
import { mat4 } from "gl-matrix"

const UNDYED_SHULKER_TEXTURE = Identifier.create("entity/shulker/shulker")

const HEAD = /(?<!piston)_(?:head|skull)$/
const WALL_HEAD = /_wall_(?=(?:head|skull)$)/

/** For each `facing`: the floor `rotation` that looks that way, and vanilla's shift up and back. */
const WALL_HEAD_PLACEMENTS: Record<string, { rotation: number; offset: [number, number, number] }> =
  {
    north: { rotation: 0, offset: [0, 0.25, 0.25] },
    east: { rotation: 4, offset: [-0.25, 0.25, 0] },
    south: { rotation: 8, offset: [0, 0.25, -0.25] },
    west: { rotation: 12, offset: [0.25, 0.25, 0] },
  }

/**
 * Vanilla heads look north at `rotation` 0 and turn clockwise. Deepslate starts at south and turns
 * the other way.
 */
const toDeepslateHead = (name: string, rotation: number): BlockState =>
  new BlockState(name, { rotation: String((24 - rotation) % 16) })

/**
 * Meshes what vanilla draws with a block entity renderer, in block units.
 *
 * Deepslate has no entry for the undyed shulker box or for wall heads, so they
 * borrow the models it has for the dyed boxes and the floor heads.
 */
export function getSpecialMesh(
  state: BlockState,
  nbt: NbtCompound | undefined,
  atlas: TextureAtlasProvider,
  cull: Cull,
): Mesh {
  const name = state.getName().toString()

  if (name === "minecraft:shulker_box") {
    return SpecialRenderers.getBlockMesh(
      new BlockState("minecraft:white_shulker_box", state.getProperties()),
      nbt,
      {
        getTextureAtlas: () => atlas.getTextureAtlas(),
        getTextureUV: () => atlas.getTextureUV(UNDYED_SHULKER_TEXTURE),
      },
      cull,
    )
  }

  if (WALL_HEAD.test(name)) {
    const { rotation, offset } = WALL_HEAD_PLACEMENTS[state.getProperty("facing") ?? "north"]
    return SpecialRenderers.getBlockMesh(
      toDeepslateHead(name.replace(WALL_HEAD, "_"), rotation),
      nbt,
      atlas,
      cull,
    ).transform(mat4.fromTranslation(mat4.create(), offset))
  }

  if (HEAD.test(name)) {
    const rotation = Number(state.getProperty("rotation") ?? 0)
    return SpecialRenderers.getBlockMesh(toDeepslateHead(name, rotation), nbt, atlas, cull)
  }

  return SpecialRenderers.getBlockMesh(state, nbt, atlas, cull)
}
