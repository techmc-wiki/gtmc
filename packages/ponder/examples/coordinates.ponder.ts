import type { PonderStoryBoard } from "@gtmc/ponder"

export default {
  schematic: "./scene_1.nbt",
  program(scene, util) {
    scene.title("debug_coords", { en: "Coordinate Space", zh: "坐标空间" })
    scene.showBasePlate()
    scene.idle(10)
    scene.world().showSection(util.select().layersFrom(1), "down")
    scene.idle(10)
    scene
      .overlay()
      .showOutlineWithText(util.select().fromTo(2, 1, 1, 4, 1, 1), 20)
      .colored("red")
      .text({ en: "Das X axis", zh: "X 轴" })
    scene.idle(20)
    scene
      .overlay()
      .showOutlineWithText(util.select().fromTo(1, 2, 1, 1, 4, 1), 20)
      .colored("green")
      .text({ en: "Das Y axis", zh: "Y 轴" })
    scene.idle(20)
    scene
      .overlay()
      .showOutlineWithText(util.select().fromTo(1, 1, 2, 1, 1, 4), 20)
      .colored("blue")
      .text({ en: "Das Z axis", zh: "Z 轴" })
  },
} satisfies PonderStoryBoard
