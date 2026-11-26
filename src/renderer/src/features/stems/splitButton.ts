/* Shared look of the transport's split buttons (metronome, key). */

/** Look of a split button's two halves: tinted with `palette` while active. */
export function splitLook(
  active: boolean,
  palette: string,
  compact?: boolean
): { variant: 'subtle' | 'ghost' | 'outline'; colorPalette: string } {
  return {
    variant: active ? 'subtle' : compact ? 'ghost' : 'outline',
    colorPalette: active ? palette : 'gray'
  }
}

/** Soft colored ring around an active split button. */
export const glow = (palette: string): string =>
  `0 0 0 1px var(--chakra-colors-${palette}-solid), 0 0 12px color-mix(in srgb, var(--chakra-colors-${palette}-solid) 55%, transparent)`
