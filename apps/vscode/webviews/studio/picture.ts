import type { Pos } from "@gtmc/microtiming/wire"

import type { ActionTarget } from "./document"

/** A name shown on a block. The active one belongs to the open form. */
export interface Mark {
  pos: Pos
  label: string
  active: boolean
}

/** Inclusive corners of a box of blocks. */
export interface Box {
  min: Pos
  max: Pos
}

export interface PickRequest {
  prompt: string
  /** Why a block cannot be chosen, or undefined when it can. */
  reject: (pos: Pos) => string | undefined
  /** Picking has ended when either of these runs. */
  done: (pos: Pos) => void
  cancel: () => void
}

/** The schematic as the forms use it. Every position is in schematic coordinates. */
export interface Picture {
  /** The box around the whole schematic. */
  bounds: Box
  /** Outline a box, or nothing. */
  frame: (box?: Box) => void
  mark: (marks: Mark[]) => void
  select: (pos: Pos) => void
  /** The readable name of the block at a position, "Air" where there is none. */
  name: (pos: Pos) => string
  /** Wait for one block. Returns a function that stops picking without calling the request. */
  pick: (request: PickRequest) => () => void
  /**
   * Report how far the view has turned around the vertical axis since this call, in degrees as a
   * camera cue counts them. Returns a function that stops reporting.
   */
  watchTurn: (report: (degrees: number) => void) => () => void
  /** The action a block can be declared as, or the reason it cannot be one. */
  target: (pos: Pos) => ActionTarget | string
}
