import type { PonderResources, PonderStoryBoard, StructureTemplate } from "@gtmc/ponder"

export interface PonderSceneLoad {
  storyBoards: PonderStoryBoard[]
  templates: StructureTemplate[]
}

export interface PonderSceneSource {
  readonly key: string
  load(resources: PonderResources, locale: string): Promise<PonderSceneLoad>
}
