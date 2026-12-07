import type { PonderStoryBoard } from "@gtmc/ponder"

export default {
  schematic: "./scene_1.nbt",
  component: "redstone_lamp",
  program(scene, util) {
    scene.title("redstone_basics", { en: "Redstone basics", zh: "红石基础" })
    scene.showBasePlate()
    scene.idle(10)
    scene.world().setBlocks(util.select().layersFrom(1), "air", false)
    scene.world().setBlock([1, 1, 2], "lever[face=floor,facing=east,powered=false]", false)
    scene
      .world()
      .setBlocks(
        util.select().fromTo(2, 1, 2, 3, 1, 2),
        "redstone_wire[east=side,west=side,power=0]",
        false,
      )
    scene.world().setBlock([4, 1, 2], "redstone_lamp[lit=false]", false)
    scene.world().showSection(util.select().layersFrom(1), "down")
    scene.idle(20)
    scene
      .overlay()
      .showText(60)
      .text({ en: "Flip the lever", zh: "拉动拉杆" })
      .pointAt(util.vector().topOf(1, 1, 2))
      .placeNearTarget()
      .attachKeyFrame()
    scene
      .overlay()
      .showControls(util.vector().topOf(1, 1, 2), "down", 40)
      .rightClick()
    scene.idle(20)
    scene.world().toggleRedstonePower(util.select().fromTo(1, 1, 2, 4, 1, 2))
    scene.effects().indicateRedstone([1, 1, 2])
    scene.idle(40)
    scene
      .overlay()
      .showOutlineWithText(util.select().position(4, 1, 2), 60)
      .colored("green")
      .text({ en: "The lamp lights up", zh: "红石灯被点亮" })
      .placeNearTarget()
    scene.rotateCameraY(90)
    scene.idle(70)
    scene.world().destroyBlock([4, 1, 2])
    scene.idle(10)
    scene
      .world()
      .createItemEntity(
        util.vector().centerOf(4, 1, 2),
        util.vector().of(0, 0.2, 0),
        "redstone_lamp",
      )
    scene.idle(30)
    scene.markAsFinished()
  },
} satisfies PonderStoryBoard
