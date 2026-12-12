/** Live mode keeps a checkpoint every this many ticks. */
export const LIVE_CHECKPOINT_EVERY = 60
/** Live mode keeps at most this many checkpoints; the oldest is dropped first. */
export const LIVE_MAX_CHECKPOINTS = 20
/** Ticks the worker computes past the last tick the page acknowledged as played. */
export const LIVE_LEAD = 2
