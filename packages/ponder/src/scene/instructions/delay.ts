import { TickingInstruction } from "../instruction"

/** Blocks the scene for a fixed number of ticks. */
export class DelayInstruction extends TickingInstruction {
  constructor(ticks: number) {
    super(true, ticks)
  }
}
