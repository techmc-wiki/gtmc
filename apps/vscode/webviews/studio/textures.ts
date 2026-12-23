import { meshSchematic } from "@gtmc/schematic/mesh"
import type { MeshData } from "@gtmc/schematic/mesh-data"
import { SchematicRenderer } from "@gtmc/schematic/renderer"
import * as nucleation from "nucleation"
import { type Gpu, init } from "vgpu"

// Types only. This module loads on demand, and the studio's own modules are in the main bundle.
import type { Camera, Cell, Scene } from "./scene"

const placeholder = "gtmc:block/placeholder"
const sides = ["down", "up", "north", "south", "west", "east"]
/** The game draws these blocks in code, so that their models are empty. */
const modelless = new Set(
  ["moving_piston", "conduit", "end_gateway", "end_portal"].map((id) => `minecraft:${id}`),
)

/** The wrapper declares `Array<number>`, but it copies typed arrays as well, and much faster. */
interface PackFiles {
  add(file: Uint8Array): void
}

function merge(files: Uint8Array[]) {
  const list = nucleation.ResourcePackList.create()
  const target = list as unknown as PackFiles
  for (const file of files) target.add(file)
  return nucleation.ResourcePack.fromList(list)
}

function readable(file: Uint8Array) {
  try {
    merge([file])
    return true
  } catch {
    return false
  }
}

/** The blocks of some resource packs, given lowest priority first. */
export class BlockPack {
  readonly source: nucleation.ResourcePack
  /** Whether some packs were left out because they are damaged or not resource packs. */
  readonly incomplete: boolean
  /** Block states known to have a definition. */
  private readonly defined = new Set<string>()

  constructor(files: Uint8Array[]) {
    let usable = files
    try {
      this.source = merge(files)
    } catch (error) {
      // One unreadable pack fails them all, without telling which one it was.
      usable = files.filter(readable)
      if (!usable.length) throw error
      this.source = merge(usable)
    }
    this.incomplete = usable.length < files.length

    // The gray that flat blocks have by default. The model has no parent, which a pack could lack.
    const pixels = Array.from({ length: 16 * 16 }, () => [0x94, 0xa3, 0xb7, 0xff]).flat()
    this.source.addTexture(placeholder, 16, 16, pixels)
    const faces = Object.fromEntries(
      sides.map((side) => [side, { texture: "#all", cullface: side }]),
    )
    this.source.addModelJson(
      placeholder,
      JSON.stringify({
        textures: { all: placeholder },
        elements: [{ from: [0, 0, 0], to: [16, 16, 16], faces }],
      }),
    )
  }

  /**
   * Give a block a plain cube if it would be left out of the mesh: blocks without a model, such as
   * those that a piston is moving, and blocks that the packs do not know.
   */
  define(state: string) {
    if (this.defined.has(state)) return
    this.defined.add(state)
    const [name] = state.split("[")
    if (!modelless.has(name)) {
      try {
        this.source.getBlockstateJson(name)
        return
      } catch {
        // The packs have no such block.
      }
    }
    const variants = { "": { model: placeholder } }
    this.source.addBlockstateJson(name, JSON.stringify({ variants }))
  }
}

/** Keeps a copy of a scene for the mesher, and turns it into triangles. */
export class SceneMesher {
  private readonly copy = nucleation.Schematic.create("scene")
  /** The highest layer in the copy. */
  private top = -Infinity

  constructor(
    private readonly pack: BlockPack,
    private readonly scene: Scene,
  ) {}

  /** Whether the last mesh shows something else than the scene up to this layer. */
  outdated(top: number) {
    return top !== this.top || this.scene.changed
  }

  /** All blocks up to a layer, or null when there are none. */
  mesh(top: number): MeshData | null {
    const { scene, copy } = this
    const changes = scene.takeChanges()
    if (!changes) {
      copy.clearContents()
      this.top = -Infinity
    }
    const from = this.top
    for (const cell of changes ?? []) if (cell.pos[1] <= from) this.write(cell)
    for (const { region, pos, state } of scene.cells(Math.min(from, top), Math.max(from, top))) {
      this.write({ region, pos, state: top > from ? state : undefined })
    }
    this.top = top
    // The mesher fails on a schematic without blocks.
    if (scene.cells(-Infinity, top).next().done) return null
    return meshSchematic(nucleation, copy, this.pack.source)
  }

  private write({ region, pos, state = "minecraft:air" }: Cell) {
    // A bubble column has no model either, but it is water with bubbles.
    if (state.startsWith("minecraft:bubble_column")) state = "minecraft:water[level=0]"
    this.pack.define(state)
    // Named regions have separate volumes. In the default one, the space between them would count.
    this.copy.setBlockInRegion(String(region), ...pos, state)
  }

  dispose() {
    this.copy.clearContents()
  }
}

/** Draws one scene on one canvas until it is disposed of or something fails. */
export class TexturedPicture {
  private readonly mesher: SceneMesher
  private readonly theme: MutationObserver
  private renderer?: SchematicRenderer
  /** When the next mesh may start. */
  private due = 0
  private timer?: number
  private disposed = false

  /** `repaint` has to lead to another `draw`. */
  constructor(
    private readonly gpu: Gpu,
    private readonly canvas: HTMLCanvasElement,
    pack: BlockPack,
    scene: Scene,
    private readonly repaint: () => void,
    private readonly onDispose: (picture: TexturedPicture) => void,
  ) {
    this.mesher = new SceneMesher(pack, scene)
    // VS Code sets the colors of a new theme on the root element.
    this.theme = new MutationObserver(repaint)
    this.theme.observe(document.documentElement, { attributeFilter: ["style"] })
  }

  /** Draw all blocks up to a layer. False when they have to be drawn in flat colors instead. */
  draw({ viewProjection, eye }: Camera, top: number) {
    if (this.disposed) return false
    try {
      const { backgroundColor } = getComputedStyle(this.canvas)
      const [red, green, blue] = backgroundColor.match(/[\d.]+/g)?.map((n) => Number(n) / 255) ?? []
      const clearColor: [number, number, number, number] = [red, green, blue, 1]
      this.renderer ??= new SchematicRenderer(this.gpu, this.canvas, { clearColor })
      this.renderer.setClearColor(clearColor)
      if (this.mesher.outdated(top)) this.refresh(this.renderer, top)
      this.renderer.render(viewProjection, eye)
      return true
    } catch (error) {
      this.fail(error)
      return false
    }
  }

  /** Mesh the scene again, or later when meshing would take more than half of the time. */
  private refresh(renderer: SchematicRenderer, top: number) {
    const start = performance.now()
    if (start < this.due) {
      this.timer ??= window.setTimeout(() => {
        this.timer = undefined
        this.repaint()
      }, this.due - start)
      return
    }
    renderer.setMesh(this.mesher.mesh(top))
    const end = performance.now()
    this.due = end + (end - start)
  }

  /** Return to flat colors for good. */
  fail(reason: unknown) {
    if (this.disposed) return
    console.error("Block textures:", reason)
    this.dispose()
    this.repaint()
  }

  dispose() {
    if (this.disposed) return
    this.disposed = true
    window.clearTimeout(this.timer)
    this.theme.disconnect()
    this.onDispose(this)
    this.mesher.dispose()
    this.renderer?.dispose()
  }
}

/** Resource packs that are ready to draw, and the GPU device that does it. */
export interface Textures {
  /** Whether some packs could not be read, so that the blocks are drawn without them. */
  incomplete: boolean
  /** `repaint` has to lead to another `draw` of the result. */
  show(canvas: HTMLCanvasElement, scene: Scene, repaint: () => void): TexturedPicture
  /** Dispose of the pictures first, or they draw flat colors from then on. */
  dispose(): void
}

export async function loadTextures(files: Uint8Array[]): Promise<Textures> {
  const pack = new BlockPack(files)
  const gpu = await init()
  const pictures = new Set<TexturedPicture>()
  function fail(reason: unknown) {
    for (const picture of pictures) picture.fail(reason)
  }
  // Most GPU errors arrive after the call that caused them.
  gpu.onError(fail)
  gpu.gpu.addEventListener("uncapturederror", ({ error }) => fail(error))
  void gpu.lost.then(fail)
  return {
    incomplete: pack.incomplete,
    show(canvas, scene, repaint) {
      const picture = new TexturedPicture(gpu, canvas, pack, scene, repaint, (closed) =>
        pictures.delete(closed),
      )
      pictures.add(picture)
      return picture
    },
    dispose() {
      gpu.dispose()
    },
  }
}
