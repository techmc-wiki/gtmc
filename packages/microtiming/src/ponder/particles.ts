/**
 * Colours of the note-block particle for each of the 25 tunings.
 *
 * Vanilla computes each channel from the normalized note with a phase-shifted
 * sine; the first and last notes come out the same green.
 */
export const NOTE_COLORS: readonly string[] = Array.from({ length: 25 }, (_, note) => colorAt(note))

/** Colour of the particle a note block tuned to `note` spawns. */
export function noteColor(note: number): string {
  const index = Math.max(0, Math.min(NOTE_COLORS.length - 1, Math.round(note)))
  return NOTE_COLORS[index]!
}

function colorAt(note: number): string {
  const hue = note / 24
  return `#${[hue, hue + 1 / 3, hue + 2 / 3]
    .map((phase) =>
      Math.round(channel(phase) * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`
}

/** The channel curve from vanilla's note particle, saturated at zero. */
function channel(hue: number): number {
  return Math.max(0, Math.sin(hue * Math.PI * 2) * 0.65 + 0.35)
}
