import {
  assertStatesSupported,
  type CoreHalf,
  emitBranch,
  type PlayMode,
  type SceneLead,
  type SimPublication,
  templateOf,
} from "@gtmc/microtiming/ponder"
import type { Branch, Core } from "@gtmc/microtiming/wire"
import type { PonderResources, PonderStoryBoard, StructureTemplate } from "@gtmc/ponder"

import type { PonderSceneLoad, PonderSceneSource } from "../render/source"

export interface SimSceneBranch {
  storyBoard: PonderStoryBoard
  template: StructureTemplate
}

/**
 * Storyboards and templates for one published simulation.
 *
 * Loading resolves the resources every later scene needs and validates the
 * publication states once; the player gets exactly the idle scene then.
 * Branch scenes are built on demand, one per branch, mode, and lead.
 */
export interface SimSceneSource extends PonderSceneSource {
  readonly publication: SimPublication
  readonly resources: PonderResources | null
  branchScene(
    branch: Branch,
    core: Core,
    mode: PlayMode,
    half: CoreHalf,
    lead: SceneLead,
    locale: string,
  ): SimSceneBranch
}

export function simSceneSource(publication: SimPublication): SimSceneSource {
  let resources: PonderResources | null = null
  const templates = new Map<string, StructureTemplate>()

  const templateFor = (nodeId: string): StructureTemplate => {
    if (!resources) throw new Error(`publication at ${publication.root}: resources are not loaded`)
    let template = templates.get(nodeId)
    if (!template) {
      template = templateOf(publication, nodeId, resources)
      templates.set(nodeId, template)
    }
    return template
  }

  return {
    key: publication.root,
    publication,
    get resources() {
      return resources
    },
    async load(next: PonderResources): Promise<PonderSceneLoad> {
      resources = next
      assertStatesSupported(publication, next)
      return {
        storyBoards: [
          {
            schematic: "",
            program: (builder, util) => {
              builder.showBasePlate()
              builder.world().showIndependentSectionImmediately(util.select().everywhere())
            },
          },
        ],
        templates: [templateFor(publication.manifest.defaultRootNodeId)],
      }
    },
    branchScene(branch, core, mode, half, lead, locale): SimSceneBranch {
      // A door branch publishes cues for both halves; play only the half being shown.
      const additions = branch.additions && {
        ...branch.additions,
        presentation: branch.additions.presentation.filter(
          (cue) => cue.half === undefined || cue.half === half,
        ),
      }
      return {
        storyBoard: {
          schematic: "",
          program: (builder, util) => {
            emitBranch(
              builder,
              util,
              core,
              mode,
              locale,
              additions,
              publication.manifest.bounds.min,
              { lead },
            )
          },
        },
        template: templateFor(branch.sourceNodeId),
      }
    },
  }
}
