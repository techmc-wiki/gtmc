# Ponder scene recipes

Each recipe is a complete `.ponder.ts` module. Replace the structure path and the coordinates
with the ones in your build. Keep the timing unless you have measured a reason to change it.

These recipes assume a structure named `machine.nbt` next to the scene file and vanilla
1.21-era block states. Adjust property values to your pack version.

## 1. Reveal and one focus

The default scene. Use it when the viewer needs to recognize the build and one part of it.

```ts
import type { PonderStoryBoard } from "@gtmc/ponder"

export default {
  schematic: "./machine.nbt",
  component: "minecraft:observer",
  program(scene, util) {
    scene.title("machine_intro", { en: "The observer", zh: "侦测器" })
    scene.showBasePlate()
    scene.idle(10)

    scene.world().showSection(util.select().layersFrom(1), "down")
    scene.idle(25)

    scene
      .overlay()
      .showOutlineWithText(util.select().position(3, 2, 3), 60)
      .colored("blue")
      .text({ en: "This face watches", zh: "这一面负责侦测" })
      .pointAt(util.vector().topOf(3, 2, 3))
      .placeNearTarget()
      .attachKeyFrame()

    scene.effects().indicateSuccess([3, 2, 3])
    scene.idle(70)
    scene.markAsFinished()
  },
} satisfies PonderStoryBoard
```

- One reveal, one focus, one hold.
- The keyframe lands 6 ticks after the text starts, when the box is fully visible.

## 2. Cause and effect: lever → dust → lamp

The canonical redstone demonstration. Show the input, perform the action, show the output.

```ts
import type { PonderStoryBoard } from "@gtmc/ponder"

export default {
  schematic: "./machine.nbt",
  component: "minecraft:redstone_lamp",
  program(scene, util) {
    scene.title("redstone_chain", { en: "A redstone chain", zh: "一条红石链路" })
    scene.showBasePlate()
    scene.idle(10)
    scene.world().showSection(util.select().layersFrom(1), "down")
    scene.idle(20)

    scene
      .overlay()
      .showOutlineWithText(util.select().position(1, 1, 2), 50)
      .colored("red")
      .text({ en: "Power starts here", zh: "信号从这里开始" })
      .placeNearTarget()
      .attachKeyFrame()
    scene.overlay().showControls(util.vector().topOf(1, 1, 2), "down", 40).rightClick()
    scene.idle(55)

    scene.world().toggleRedstonePower(util.select().fromTo(1, 1, 2, 5, 1, 2))
    scene.effects().indicateRedstone([1, 1, 2])
    scene.idle(20)

    scene
      .overlay()
      .showOutlineWithText(util.select().position(5, 1, 2), 60)
      .colored("green")
      .text({ en: "The lamp lights up", zh: "红石灯被点亮" })
      .placeNearTarget()
      .attachKeyFrame()
    scene.effects().indicateSuccess([5, 1, 2])
    scene.idle(70)
    scene.markAsFinished()
  },
} satisfies PonderStoryBoard
```

- `toggleRedstonePower` flips the lever and the lamp; the wire tint changes with power.
- The input hint answers "what do I do?" before the action.
- The output gets green, matching its success meaning.

## 3. Progressive assembly

Use when the lesson is the order in which parts combine, not the finished machine.

```ts
import type { PonderStoryBoard } from "@gtmc/ponder"

export default {
  schematic: "./machine.nbt",
  program(scene, util) {
    scene.title("assembly_order", { en: "How it is assembled", zh: "装配顺序" })
    scene.showBasePlate()
    scene.idle(10)

    scene.world().showSection(util.select().layers(1, 1), "down")
    scene.idle(15)
    scene
      .overlay()
      .showText(40)
      .text({ en: "Base first", zh: "先放底座" })
      .placeNearTarget()
      .pointAt(util.vector().centerOf(3, 1, 3))
    scene.idle(40)

    const core = scene.world().showIndependentSection(
      util.select().position(3, 2, 3),
      "down",
    )
    scene.idle(15)

    scene.world().showSectionAndMerge(util.select().position(3, 3, 3), "down", core)
    scene.idle(15)

    scene.overlay().showOutline("blue", "core", util.select().fromTo(2, 2, 2, 4, 3, 4), 50)
    scene.addKeyframe()
    scene.idle(50)

    scene.world().showSection(util.select().layersFrom(4), "down")
    scene.idle(30)
    scene.markAsFinished()
  },
} satisfies PonderStoryBoard
```

- The base is a normal section; the core is independent so later parts can merge into it.
- `showSectionAndMerge` keeps the group identity, which matters if you later move it.

## 4. Swap a block and show the state change

```ts
import type { PonderStoryBoard } from "@gtmc/ponder"

export default {
  schematic: "./machine.nbt",
  program(scene, util) {
    scene.title("state_swap", { en: "Changing state", zh: "切换方块状态" })
    scene.showBasePlate()
    scene.idle(10)
    scene.world().showSection(util.select().layersFrom(1), "down")
    scene.idle(25)
    scene.world().setBlock([3, 1, 3], "minecraft:redstone_lamp[lit=false]", false)
    scene.idle(8)

    scene.overlay().showOutline("white", 0, util.select().position(3, 1, 3), 45)
    scene.idle(45)

    scene.world().modifyBlock(
      [3, 1, 3],
      (state) => state.with("lit", state.get("lit") === "true" ? "false" : "true"),
      false,
    )
    scene.effects().indicateSuccess([3, 1, 3])
    scene.idle(25)

    scene
      .overlay()
      .showOutlineWithText(util.select().position(3, 1, 3), 55)
      .colored("green")
      .text({ en: "Now it is lit", zh: "现在它被点亮了" })
      .placeNearTarget()
    scene.idle(65)
    scene.markAsFinished()
  },
} satisfies PonderStoryBoard
```

- `modifyBlock` parses the returned state at tick time; use it for logic, not for a fixed
  replacement.
- `spawnParticles: false` because the block is not destroyed.

## 5. Move a part into place

```ts
import type { PonderStoryBoard } from "@gtmc/ponder"

export default {
  schematic: "./machine.nbt",
  program(scene, util) {
    scene.title("part_moves", { en: "The part moves", zh: "部件移动" })
    scene.showBasePlate()
    scene.idle(10)
    scene.world().showSection(util.select().layersFrom(1), "down")
    scene.idle(25)

    const part = scene.world().makeSectionIndependent(util.select().fromTo(3, 2, 3, 5, 3, 5))
    scene.idle(10)

    scene.world().moveSection(part, [0, 2, 0], 15)
    scene.idle(20)
    scene.overlay().showOutline("blue", "part", util.select().fromTo(3, 4, 3, 5, 5, 5), 40)
    scene.idle(40)
    scene.world().moveSection(part, [0, -2, 0], 15)
    scene.idle(25)
    scene.markAsFinished()
  },
} satisfies PonderStoryBoard
```

- Use `makeSectionIndependent` to detach a region from the base before moving it.
- Move 8–15 ticks for a readable slide; 0 to snap.

## 6. Rotate a part around its joint

```ts
import type { PonderStoryBoard } from "@gtmc/ponder"

export default {
  schematic: "./machine.nbt",
  program(scene, util) {
    scene.title("hinge", { en: "Around the hinge", zh: "绕铰链旋转" })
    scene.showBasePlate()
    scene.idle(10)
    scene.world().showSection(util.select().layersFrom(1), "down")
    scene.idle(25)

    const door = scene.world().makeSectionIndependent(util.select().fromTo(2, 1, 2, 4, 3, 2))
    scene.world().configureCenterOfRotation(door, util.vector().centerOf(2, 1, 2))
    scene.idle(10)

    scene.world().rotateSection(door, 0, -90, 0, 20)
    scene.idle(25)
    scene
      .overlay()
      .showText(50)
      .text({ en: "It swings open", zh: "它向外打开" })
      .pointAt(util.vector().centerOf(4, 2, 2))
      .placeNearTarget()
      .attachKeyFrame()
    scene.idle(60)
    scene.markAsFinished()
  },
} satisfies PonderStoryBoard
```

- **Always configure the pivot** for anything that looks hinged. The default pivot is the
  selection center, which swings the part around itself, not around the joint.
- The angle sign depends on the side; check the preview.

## 7. Break a block and drop the item

```ts
import type { PonderStoryBoard } from "@gtmc/ponder"

export default {
  schematic: "./machine.nbt",
  program(scene, util) {
    scene.title("break_and_drop", { en: "Breaking the block", zh: "破坏方块" })
    scene.showBasePlate()
    scene.idle(10)
    scene.world().showSection(util.select().layersFrom(1), "down")
    scene.idle(25)
    scene.world().setBlock([3, 2, 3], "minecraft:stone", false)
    scene.idle(8)

    scene
      .overlay()
      .showOutlineWithText(util.select().position(3, 2, 3), 50)
      .colored("red")
      .text({ en: "Break this block", zh: "破坏这个方块" })
      .placeNearTarget()
      .attachKeyFrame()
    scene.overlay().showControls(util.vector().topOf(3, 2, 3), "down", 40).leftClick()
    scene.idle(55)

    scene.world().destroyBlock([3, 2, 3])
    scene.idle(12)
    scene.world().createItemEntity(
      util.vector().centerOf(3, 2, 3),
      util.vector().of(0, 0.2, 0),
      "minecraft:redstone",
    )
    scene.idle(30)
    scene.markAsFinished()
  },
} satisfies PonderStoryBoard
```

- `destroyBlock` already spawns the break effect; do not add another block particle burst.
- The item entity falls and spins. Give it a small upward motion so it reads as a drop.

## 8. Staged breaking

```ts
import type { PonderStoryBoard } from "@gtmc/ponder"

export default {
  schematic: "./machine.nbt",
  program(scene, util) {
    scene.title("breaking_stages", { en: "Ten hits", zh: "十次破坏" })
    scene.showBasePlate()
    scene.idle(10)
    scene.world().showSection(util.select().layersFrom(1), "down")
    scene.idle(25)
    scene.world().setBlock([3, 2, 3], "minecraft:stone", false)
    scene.idle(8)

    scene
      .overlay()
      .showOutlineWithText(util.select().position(3, 2, 3), 120)
      .colored("red")
      .text({ en: "Watch the cracks", zh: "注意裂纹" })
      .placeNearTarget()
      .attachKeyFrame()

    for (let i = 0; i < 9; i += 1) {
      scene.world().incrementBlockBreakingProgress([3, 2, 3])
      scene.idle(4)
    }
    scene.effects().indicateRedstone([3, 2, 3])
    scene.idle(20)
    scene.markAsFinished()
  },
} satisfies PonderStoryBoard
```

- The first call shows stage 0; the ninth destroys the block. Use 3–5 ticks between calls.
- Do not show a text longer than the action; 120 ticks covers this loop.

## 9. Camera turn to the other side

```ts
import type { PonderStoryBoard } from "@gtmc/ponder"

export default {
  schematic: "./machine.nbt",
  program(scene, util) {
    scene.title("two_sides", { en: "Two sides of the machine", zh: "机器的两面" })
    scene.showBasePlate()
    scene.idle(10)
    scene.world().showSection(util.select().layersFrom(1), "down")
    scene.idle(25)

    scene
      .overlay()
      .showText(45)
      .text({ en: "Input here", zh: "这里是输入" })
      .pointAt(util.vector().topOf(1, 2, 3))
      .placeNearTarget()
    scene.idle(50)

    scene.rotateCameraY(90)
    scene.idle(45)

    scene
      .overlay()
      .showOutlineWithText(util.select().position(5, 2, 3), 55)
      .colored("green")
      .text({ en: "Output here", zh: "这里是输出" })
      .placeNearTarget()
      .attachKeyFrame()
    scene.idle(65)
    scene.markAsFinished()
  },
} satisfies PonderStoryBoard
```

- Rotate only when the other side carries new information.
- The exponential camera chase needs the hold; if you cut it short, the frame is mid-turn.

## 10. Particle and sound-like emphasis

```ts
import type { PonderStoryBoard } from "@gtmc/ponder"

export default {
  schematic: "./machine.nbt",
  program(scene, util) {
    scene.title("emphasis", { en: "The puff", zh: "成功的提示" })
    scene.showBasePlate()
    scene.idle(10)
    scene.world().showSection(util.select().layersFrom(1), "down")
    scene.idle(25)
    scene.world().setBlock([3, 1, 3], "minecraft:lever[face=floor,facing=east,powered=false]", false)
    scene.idle(8)

    scene.world().modifyBlock([3, 1, 3], (state) => state.with("powered", true), false)
    scene.effects().indicateSuccess([3, 1, 3])
    scene.effects().emitParticles(
      util.vector().centerOf(3, 1, 3),
      scene.effects().simpleParticleEmitter("poof", util.vector().of(0, 0.05, 0)),
      2,
      10,
    )
    scene.idle(30)

    scene
      .overlay()
      .showOutlineWithText(util.select().position(3, 1, 3), 50)
      .colored("green")
      .text({ en: "It worked", zh: "成功了" })
      .placeNearTarget()
    scene.idle(60)
    scene.markAsFinished()
  },
} satisfies PonderStoryBoard
```

- One success cue per action. `indicateSuccess` plus a custom burst on the *same* beat is
  redundant; use one or the other unless the second carries a different meaning.

## 11. Multiple scenes in one module

```ts
import type { PonderStoryBoard } from "@gtmc/ponder"

const reveal: PonderStoryBoard = {
  schematic: "./machine.nbt",
  program(scene, util) {
    scene.title("machine_reveal", { en: "What it looks like", zh: "它长什么样" })
    scene.showBasePlate()
    scene.idle(10)
    scene.world().showSection(util.select().layersFrom(1), "down")
    scene.idle(40)
    scene.markAsFinished()
  },
}

const flow: PonderStoryBoard = {
  schematic: "./machine.nbt",
  component: "minecraft:hopper",
  program(scene, util) {
    scene.title("machine_flow", { en: "How items move", zh: "物品如何流动" })
    scene.showBasePlate()
    scene.idle(10)
    scene.world().showSection(util.select().layersFrom(1), "down")
    scene.idle(20)
    scene.overlay().showText(50).text({ en: "From here", zh: "从这里" }).pointAt(util.vector().topOf(2, 2, 2)).placeNearTarget()
    scene.idle(60)
    scene.overlay().showText(50).text({ en: "To here", zh: "到这里" }).pointAt(util.vector().topOf(5, 2, 2)).placeNearTarget()
    scene.idle(60)
    scene.markAsFinished()
  },
}

export default [reveal, flow]
```

- Each storyboard is an independent scene with its own timeline and structure copy.
- Use multiple scenes when the viewer needs a recognition beat before the mechanism beat.
- Do not split a single causal chain across scenes; the viewer loses the connection.

## 12. One-shot custom logic

```ts
import type { PonderStoryBoard } from "@gtmc/ponder"

export default {
  schematic: "./machine.nbt",
  program(scene, util) {
    scene.title("callback", { en: "Only the matching block", zh: "只改匹配的方块" })
    scene.showBasePlate()
    scene.idle(10)
    scene.world().showSection(util.select().layersFrom(1), "down")
    scene.idle(25)
    scene.world().setBlock([3, 1, 3], "minecraft:redstone_lamp[lit=false]", false)
    scene.idle(8)

    scene.addInstruction((context) => {
      const state = context.getBlockState([3, 1, 3])
      if (state?.name === "minecraft:redstone_lamp") {
        context.setBlock([3, 1, 3], state.with("lit", true))
      }
    })
    scene.idle(20)

    scene.overlay().showText(45).text({ en: "Changed in code", zh: "通过代码改变" }).placeNearTarget()
    scene.idle(55)
    scene.markAsFinished()
  },
} satisfies PonderStoryBoard
```

- `addInstruction` runs once when reached. Use it for conditional changes; use the typed
  builder methods otherwise.
- The callback runs during the scene, not while the storyboard is being written.
- Changing a block through the callback invalidates the section mesh in the reference player.

## Recipe selection guide

| Goal | Recipe |
|---|---|
| Introduce a build | 1 |
| Show input → output | 2 |
| Teach assembly order | 3 |
| Show a state change | 4 |
| Show a part moving | 5 |
| Show a hinge/rotation | 6 |
| Show destruction and a drop | 7, 8 |
| Show the other side | 9 |
| Emphasize a result | 10 |
| Split a lesson into beats | 11 |
| Conditional logic | 12 |
