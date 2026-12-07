import type { Pos } from "../wire"
import { offset } from "../world/geometry"
import { NOTIFY_ALL } from "../world/world"
import { isReceivingPower } from "./redstone"
import type { BlockTypeDef, RuleWorld, StateId } from "./registry"

/** `Instrument` in declaration order; the first 16 are `BASE_BLOCK` instruments. */
const INSTRUMENTS = [
  "harp",
  "basedrum",
  "snare",
  "hat",
  "bass",
  "flute",
  "bell",
  "guitar",
  "chime",
  "xylophone",
  "iron_xylophone",
  "cow_bell",
  "didgeridoo",
  "bit",
  "banjo",
  "pling",
  "zombie",
  "skeleton",
  "creeper",
  "dragon",
  "wither_skeleton",
  "piglin",
  "custom_head",
]
const isNotBaseBlock = (instrument: string) => INSTRUMENTS.indexOf(instrument) >= 16

const instrumentAt = (w: RuleWorld, pos: Pos) =>
  w.states.typeOf(w.getState(pos)).material.instrument

/** `NoteBlock#getStateWithInstrument`: a mob head above wins, otherwise the block below. */
function withInstrument(w: RuleWorld, pos: Pos, state: StateId): StateId {
  const above = instrumentAt(w, offset(pos, "up"))
  if (isNotBaseBlock(above)) return w.states.with(state, "instrument", above)
  const below = instrumentAt(w, offset(pos, "down"))
  return w.states.with(state, "instrument", isNotBaseBlock(below) ? "harp" : below)
}

/** `NoteBlock#playNote`: only the block event; sound and game events are not simulated. */
function playNote(w: RuleWorld, pos: Pos, state: StateId) {
  const instrument = w.states.prop(state, "instrument")
  if (isNotBaseBlock(instrument) || w.states.typeOf(w.getState(offset(pos, "up"))).material.isAir) {
    w.addBlockEvent(pos, w.states.typeOf(state), 0, 0)
  }
}

export const noteBlock: BlockTypeDef = {
  id: "minecraft:note_block",
  properties: {
    instrument: INSTRUMENTS,
    note: Array.from({ length: 25 }, (_, i) => String(i)),
    powered: ["true", "false"],
  },
  material: { isAir: false, fullSquare: true, solidBlock: true, instrument: "bass" },
  action: "note_block",
  behavior: {
    checkCold: (w, _pos, state) =>
      isNotBaseBlock(w.states.prop(state, "instrument"))
        ? "mob head instruments are not supported"
        : null,
    onUse(w, pos, state) {
      const next = w.states.with(
        state,
        "note",
        String((Number(w.states.prop(state, "note")) + 1) % 25),
      )
      w.setBlockState(pos, next, NOTIFY_ALL)
      playNote(w, pos, next)
      return "CONSUME"
    },
    neighborUpdate(w, pos, state) {
      const powered = isReceivingPower(w, pos)
      if (powered === (w.states.prop(state, "powered") === "true")) return
      if (powered) playNote(w, pos, state)
      w.setBlockState(pos, w.states.with(state, "powered", String(powered)), NOTIFY_ALL)
    },
    getStateForNeighborUpdate: (w, pos, state, direction) =>
      direction === "up" || direction === "down" ? withInstrument(w, pos, state) : state,
    // Reads pitch and instrument when the event runs, not when it was queued.
    onSyncedBlockEvent(w, pos, state) {
      const instrument = w.states.prop(state, "instrument")
      if (!isNotBaseBlock(instrument)) w.emitNoteParticle(pos, Number(w.states.prop(state, "note")))
      // Custom heads need a skull block entity above, which this engine never has.
      return instrument !== "custom_head"
    },
  },
}
