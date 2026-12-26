import {
  assertStatesSupported,
  type CoreHalf,
  emitBranch,
  LEAD_TICKS,
  type PlayMode,
  type SimPublication,
  templateOf,
} from "@gtmc/microtiming/ponder"
import type { Core, GraphBranch, Step } from "@gtmc/microtiming/wire"
import type { PonderResources, PonderStoryBoard, StructureTemplate } from "@gtmc/ponder"

import type { PonderSceneLoad, PonderSceneSource } from "../ponder/render/source"

export interface MicrotimingSceneBranch {
  storyBoard: PonderStoryBoard
  template: StructureTemplate
}

/**
 * The scene that stands a snapshot's structure up and lets it rest there: no run and no
 * events. Ponder draws blocks only through a section it builds on the first tick, so
 * callers seek past that tick before showing the scene.
 */
function standingBoard(): PonderStoryBoard {
  return {
    schematic: "",
    program: (builder, util) => {
      builder.removeShadow()
      builder.usePerspective()
      builder.world().showIndependentSectionImmediately(util.select().everywhere())
      builder.idle(LEAD_TICKS)
    },
  }
}

/**
 * Storyboards and templates for one published simulation.
 *
 * Loading resolves the resources every later scene needs and validates the
 * publication states once; the player gets exactly the idle scene then.
 * Branch scenes are built on demand, one per branch, mode, and half; a node's
 * own snapshot is built on demand too, for jumping to it.
 */
export interface MicrotimingSceneSource extends PonderSceneSource {
  readonly publication: SimPublication
  readonly resources: PonderResources | null
  branchScene(
    branch: GraphBranch,
    core: Core,
    steps: readonly Step[],
    mode: PlayMode,
    half: CoreHalf,
    locale: string,
    paced: ReadonlySet<number>,
  ): MicrotimingSceneBranch
  /** One node's own snapshot, with nothing playing: a place to rest, not a run. */
  nodeScene(nodeId: string): MicrotimingSceneBranch
}

export function microtimingSceneSource(publication: SimPublication): MicrotimingSceneSource {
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
        storyBoards: [standingBoard()],
        templates: [templateFor(publication.manifest.defaultRootNodeId)],
      }
    },
    branchScene(branch, core, steps, mode, half, locale, paced): MicrotimingSceneBranch {
      const track = "track" in branch ? branch.track : branch.doorTracks[half]
      return {
        storyBoard: {
          schematic: "",
          program: (builder, util) => {
            emitBranch(
              builder,
              util,
              core,
              steps,
              mode,
              locale,
              publication.manifest.intro ?? [],
              track.presentation ?? [],
              publication.manifest.bounds.min,
              paced,
            )
          },
        },
        template: templateFor(branch.sourceNodeId),
      }
    },
    nodeScene(nodeId): MicrotimingSceneBranch {
      return {
        storyBoard: standingBoard(),
        template: templateFor(nodeId),
      }
    },
  }
}
