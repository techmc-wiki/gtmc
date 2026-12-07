/**
 * Error type for every author-facing failure in Ponder scenes.
 *
 * Scenes are written in the articles repository, so messages are part of the
 * authoring experience and deliberately keep the offending value in the text.
 */
export class PonderError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "PonderError"
  }
}
