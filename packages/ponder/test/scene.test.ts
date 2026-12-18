import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

import {
  AABB,
  BlockPos,
  type BlockPosLike,
  createPonderResources,
  createScene,
  parseBlockState,
  PonderError,
  type PonderResourcesJson,
  type PonderScene,
  type PonderStoryBoard,
  type SectionLink,
  type StructureTemplate,
  TextWindowElement,
  toBlockPos,
  WorldSectionElement,
} from "@gtmc/ponder"
import { NbtCompound, NbtString } from "deepslate/nbt"
import { describe, expect, test } from "vite-plus/test"

const FIXTURES_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures")

const resources = createPonderResources(
  JSON.parse(
    readFileSync(path.join(FIXTURES_DIR, "mini-resources.json"), "utf-8"),
  ) as PonderResourcesJson,
)

type TemplateEntry = readonly [BlockPosLike, string]

function template(entries: readonly TemplateEntry[] = []): StructureTemplate {
  return {
    size: new BlockPos(5, 3, 5),
    blocks: entries.map(([position, state]) => ({
      pos: toBlockPos(position),
      state: parseBlockState(state, resources),
    })),
    unknownBlocks: [],
    ignoredEntityCount: 0,
  }
}

const REDSTONE_ENTRIES = [
  [new BlockPos(1, 1, 1), "lever[face=floor,facing=east,powered=false]"],
  [new BlockPos(2, 1, 1), "redstone_lamp[lit=false]"],
  [new BlockPos(3, 1, 1), "stone"],
] as const satisfies readonly TemplateEntry[]

function storyBoard(program: PonderStoryBoard["program"]): PonderStoryBoard {
  return { schematic: "./scene_1.nbt", program }
}

function textElement(scene: PonderScene): TextWindowElement {
  const element = scene.elements.find(
    (candidate): candidate is TextWindowElement => candidate instanceof TextWindowElement,
  )
  if (!element) throw new Error("Expected a text window")
  return element
}

function serializeScene(scene: PonderScene): {
  blocks: string[]
  offsets: [number, number, number][]
  particles: number
} {
  const offsets: [number, number, number][] = []
  for (const element of scene.elements) {
    if (element instanceof WorldSectionElement) offsets.push(element.offset.toArray())
  }

  return {
    blocks: scene.level
      .blocks()
      .map((block) => `${block.pos.key()}=${block.state.toString()}`)
      .toSorted(),
    offsets,
    particles: scene.particles.particles.length,
  }
}

describe("scene runtime", () => {
  test("text windows run on their own clock without extending the scene", () => {
    const scene = createScene(
      storyBoard((builder) => {
        builder.idle(10)
        builder.overlay().showText(20).text("a")
        builder.idle(5)
        builder.markAsFinished()
      }),
      template(),
      resources,
    )

    scene.begin()

    expect(scene.totalTime).toBe(15)
    expect(scene.elements.some((element) => element instanceof TextWindowElement)).toBe(false)

    for (let tick = 0; tick < 11; tick += 1) scene.tick()

    const text = textElement(scene)
    expect(text.fade.value).toBeGreaterThan(0)

    for (let tick = 0; tick < 5; tick += 1) scene.tick()

    expect(scene.elements).toContain(text)
    expect(scene.finished).toBe(true)
  })

  test("keyframes are placed when the schedule is started", () => {
    const immediate = createScene(
      storyBoard((builder) => {
        builder.idle(10)
        builder.addKeyframe()
      }),
      template(),
      resources,
    )
    immediate.begin()

    expect(immediate.keyframes).toEqual([10])

    const lazy = createScene(
      storyBoard((builder) => {
        builder.idle(10)
        builder.addLazyKeyframe()
      }),
      template(),
      resources,
    )
    lazy.begin()

    expect(lazy.keyframes).toEqual([16])
  })

  test("seeking reproduces the state reached by ticking", () => {
    const entry = storyBoard((builder, util) => {
      builder.idle(2)
      const link = builder
        .world()
        .showIndependentSectionImmediately(util.select().position(1, 1, 1))
      builder.world().moveSection(link, [0, 2, 0], 10)
      builder.world().setBlock([2, 1, 1], "red_stained_glass", false)
      builder.idle(10)
    })

    const played = createScene(entry, template(REDSTONE_ENTRIES), resources)
    played.begin()
    for (let tick = 0; tick < 37; tick += 1) played.tick()

    const sought = createScene(entry, template(REDSTONE_ENTRIES), resources)
    sought.seekToTime(37)

    expect(serializeScene(sought)).toEqual(serializeScene(played))
  })

  test("seeking to the timeline end reaches the state after playback", () => {
    const entry = storyBoard((builder) => {
      builder.idle(20)
      builder.world().setBlock([1, 1, 1], "red_stained_glass", false)
      builder.markAsFinished()
    })

    const played = createScene(entry, template(), resources)
    played.begin()
    while (!played.finished) played.tick()

    const sought = createScene(entry, template(), resources)
    sought.begin()
    sought.seekToTime(sought.totalTime)

    expect(sought.totalTime).toBe(20)
    expect(sought.finished).toBe(true)
    expect(sought.level.getBlock([1, 1, 1])?.state.name).toBe("minecraft:red_stained_glass")
    expect(serializeScene(sought)).toEqual(serializeScene(played))
  })

  test("setBlocks fills air while replaceBlocks leaves it alone", () => {
    const filling = createScene(
      storyBoard((builder, util) => {
        builder
          .world()
          .setBlocks(util.select().fromTo([0, 1, 1], [1, 1, 1]), "red_stained_glass", false)
      }),
      template([[new BlockPos(0, 1, 1), "stone"]]),
      resources,
    )
    filling.begin()
    filling.tick()

    expect(filling.level.getBlock([0, 1, 1])?.state.name).toBe("minecraft:red_stained_glass")
    expect(filling.level.getBlock([1, 1, 1])?.state.name).toBe("minecraft:red_stained_glass")

    const replacing = createScene(
      storyBoard((builder, util) => {
        builder
          .world()
          .replaceBlocks(util.select().fromTo([0, 1, 1], [1, 1, 1]), "red_stained_glass", false)
      }),
      template([[new BlockPos(0, 1, 1), "stone"]]),
      resources,
    )
    replacing.begin()
    replacing.tick()

    expect(replacing.level.getBlock([0, 1, 1])?.state.name).toBe("minecraft:red_stained_glass")
    expect(replacing.level.getBlock([1, 1, 1])).toBeNull()
  })

  test("toggleRedstonePower flips levers and lamps", () => {
    const scene = createScene(
      storyBoard((builder, util) => {
        builder.world().toggleRedstonePower(util.select().fromTo([1, 1, 1], [2, 1, 1]))
      }),
      template(REDSTONE_ENTRIES),
      resources,
    )
    scene.begin()
    scene.tick()

    expect(scene.level.getBlock([1, 1, 1])?.state.get("powered")).toBe("true")
    expect(scene.level.getBlock([2, 1, 1])?.state.get("lit")).toBe("true")
  })

  test("cycleBlockProperty walks the allowed values", () => {
    const expected = ["east", "north", "south", "west", "east"]

    for (let cycles = 0; cycles < expected.length; cycles += 1) {
      const scene = createScene(
        storyBoard((builder) => {
          for (let i = 0; i < cycles; i += 1) {
            builder.world().cycleBlockProperty([1, 1, 1], "facing")
          }
        }),
        template(REDSTONE_ENTRIES),
        resources,
      )
      scene.begin()
      if (cycles > 0) scene.tick()

      expect(scene.level.getBlock([1, 1, 1])?.state.get("facing")).toBe(expected[cycles])
    }
  })

  test("modifyBlock keeps block entity data when only the state changes", () => {
    const nbt = new NbtCompound()
      .set("id", new NbtString("minecraft:barrel"))
      .set("CustomName", new NbtString("storage"))
    const scene = createScene(
      storyBoard((builder) => {
        builder.world().modifyBlock([1, 1, 1], (state) => state.with("open", "true"), false)
      }),
      {
        size: new BlockPos(3, 3, 3),
        blocks: [{ pos: new BlockPos(1, 1, 1), state: parseBlockState("barrel", resources), nbt }],
        unknownBlocks: [],
        ignoredEntityCount: 0,
      },
      resources,
    )
    scene.begin()
    scene.tick()

    const block = scene.level.getBlock([1, 1, 1])
    expect(block?.state.get("open")).toBe("true")
    expect(block?.nbt?.getString("CustomName")).toBe("storage")
  })

  test("restoreBlocks brings back template block entity data", () => {
    const nbt = new NbtCompound()
      .set("id", new NbtString("minecraft:barrel"))
      .set("CustomName", new NbtString("storage"))
    const scene = createScene(
      storyBoard((builder, util) => {
        builder.world().setBlock([1, 1, 1], "stone", false)
        builder.world().restoreBlocks(util.select().position(1, 1, 1))
      }),
      {
        size: new BlockPos(3, 3, 3),
        blocks: [{ pos: new BlockPos(1, 1, 1), state: parseBlockState("barrel", resources), nbt }],
        unknownBlocks: [],
        ignoredEntityCount: 0,
      },
      resources,
    )
    scene.begin()
    scene.tick()

    const block = scene.level.getBlock([1, 1, 1])
    expect(block?.state.name).toBe("minecraft:barrel")
    expect(block?.nbt?.getString("CustomName")).toBe("storage")
  })

  test("breaking progress advances to stage 7 before destroying the block", () => {
    const incrementing = createScene(
      storyBoard((builder) => {
        for (let i = 0; i < 8; i += 1) {
          builder.world().incrementBlockBreakingProgress([1, 1, 1])
        }
      }),
      template(REDSTONE_ENTRIES),
      resources,
    )
    incrementing.begin()
    incrementing.tick()

    expect(incrementing.level.breakingProgress.get(new BlockPos(1, 1, 1).key())).toBe(7)
    expect(incrementing.level.getBlock([1, 1, 1])?.state.name).toBe("minecraft:lever")

    const destroying = createScene(
      storyBoard((builder) => {
        for (let i = 0; i < 9; i += 1) {
          builder.world().incrementBlockBreakingProgress([1, 1, 1])
        }
      }),
      template(REDSTONE_ENTRIES),
      resources,
    )
    destroying.begin()
    destroying.tick()

    expect(destroying.level.getBlock([1, 1, 1])).toBeNull()
    expect(destroying.level.breakingProgress.get(new BlockPos(1, 1, 1).key())).toBeUndefined()
  })

  test("SceneContext.setBlock invalidates the section mesh", () => {
    let link: SectionLink | null = null
    const scene = createScene(
      storyBoard((builder, util) => {
        link = builder.world().showIndependentSectionImmediately(util.select().position(1, 1, 1))
        builder.addInstruction((context) => {
          context.setBlock([1, 1, 1], "redstone_lamp[lit=true]")
        })
      }),
      template(REDSTONE_ENTRIES),
      resources,
    )
    scene.begin()
    scene.tick()

    const section = scene.resolve(link!)
    expect(section).toBeInstanceOf(WorldSectionElement)
    expect(scene.level.getBlock([1, 1, 1])?.state.name).toBe("minecraft:redstone_lamp")
    expect((section as WorldSectionElement).meshVersion).toBe(1)
  })

  test("moveSection animates its offset and lands exactly on the target", () => {
    let link: SectionLink | null = null
    const scene = createScene(
      storyBoard((builder, util) => {
        link = builder.world().showIndependentSectionImmediately(util.select().position(1, 1, 1))
        builder.world().moveSection(link, [0, 2, 0], 10)
      }),
      template(REDSTONE_ENTRIES),
      resources,
    )
    scene.begin()

    for (let tick = 0; tick < 5; tick += 1) scene.tick()

    if (link === null) throw new Error("Expected a section link")
    const section = scene.resolve(link)
    if (!(section instanceof WorldSectionElement)) throw new Error("Expected a world section")

    expect(section.offset.y).toBeCloseTo(1, 10)

    for (let tick = 0; tick < 5; tick += 1) scene.tick()

    expect(section.offset.y).toBe(2)
  })

  test("a chasing outline keeps its previous box for interpolation", () => {
    const scene = createScene(
      storyBoard(() => {}),
      template(),
      resources,
    )
    scene.begin()
    const slot = {}
    const start = new AABB([0, 0, 0], [1, 1, 1])
    const next = new AABB([2, 0, 2], [3, 1, 3])

    scene.outliner.showAabb("white", slot, start)
    scene.tick()
    scene.outliner.showAabb("white", slot, next)
    scene.tick()

    const [segment] = scene.outliner.segments()
    if (!segment) throw new Error("Expected an outline segment")
    expect(segment.x1).toBeCloseTo(1, 10)
    expect(segment.z1).toBeCloseTo(1, 10)
  })

  test("sections revealed with a fade rotate around their own center", () => {
    let link: SectionLink | null = null
    const scene = createScene(
      storyBoard((builder, util) => {
        link = builder
          .world()
          .showIndependentSection(util.select().fromTo([1, 1, 1], [2, 1, 2]), "up")
        builder.world().rotateSection(link, 0, 90, 0, 10)
      }),
      template(),
      resources,
    )
    scene.begin()
    scene.tick()

    if (link === null) throw new Error("Expected a section link")
    const section = scene.resolve(link)
    if (!(section instanceof WorldSectionElement)) throw new Error("Expected a world section")
    expect(section.centerOfRotation.toArray()).toEqual([2, 1.5, 2])
  })

  test("modifyBlock validates properties on returned states", () => {
    const invalidValue = createScene(
      storyBoard((builder) => {
        builder.world().modifyBlock([2, 1, 1], (state) => state.with("lit", "maybe"), false)
      }),
      template(REDSTONE_ENTRIES),
      resources,
    )

    expect(() => {
      invalidValue.begin()
      invalidValue.tick()
    }).toThrow("Invalid value 'maybe' for property 'lit' of 'minecraft:redstone_lamp'")

    const unknownProperty = createScene(
      storyBoard((builder) => {
        builder.world().modifyBlock([2, 1, 1], (state) => state.with("powered", "true"), false)
      }),
      template(REDSTONE_ENTRIES),
      resources,
    )

    expect(() => {
      unknownProperty.begin()
      unknownProperty.tick()
    }).toThrow("Unknown property 'powered' for block 'minecraft:redstone_lamp'")
  })

  test("invalid block states fail while the program is running", () => {
    const entry = storyBoard((builder) => {
      builder.world().setBlock([0, 1, 1], "stone[foo=bar]", false)
    })

    expect(() => createScene(entry, template(), resources)).toThrow(PonderError)
    expect(() => createScene(entry, template(), resources)).toThrow(
      "Unknown property 'foo' for block 'minecraft:stone'",
    )
  })
})
