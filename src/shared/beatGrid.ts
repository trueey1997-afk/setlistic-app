import type { BeatGrid, TimeSignature } from './types'

export const BPM_RANGE = { min: 20, max: 400 } as const
/** offsetMs may go this far before 0 (a grid whose bar 1 is a pickup ahead of the audio). */
export const MIN_OFFSET_MS = -10_000

/** Grid for a song nobody has aligned yet: the song's BPM (or 120), 4/4, bar 1 at 0. */
export function defaultGrid(bpm: number | null | undefined): BeatGrid {
  return { bpm: clampBpm(bpm ?? 120), offsetMs: 0, timeSignature: '4/4', countIn: false }
}

export function clampBpm(bpm: number): number {
  return Math.round(Math.min(BPM_RANGE.max, Math.max(BPM_RANGE.min, bpm)) * 100) / 100
}

export function beatsPerBar(signature: TimeSignature): number {
  return Number(signature.split('/')[0])
}

/** Length of one beat, in seconds. */
export const beatSeconds = (grid: BeatGrid): number => 60 / grid.bpm

/** Index of the first beat at or after `seconds` (beat 0 = bar 1 beat 1; earlier ones are negative). */
export function beatIndexFrom(grid: BeatGrid, seconds: number): number {
  return Math.ceil((seconds - grid.offsetMs / 1000) / beatSeconds(grid) - 1e-6) || 0 // no −0
}

/** Non-negative remainder, for beat-in-bar of negative beat indexes. */
export const mod = (n: number, m: number): number => ((n % m) + m) % m

/** Bar and beat (both from 1) playing at `seconds`. Bars before bar 1 count down: 0, −1, … */
export function barBeatAt(grid: BeatGrid, seconds: number): { bar: number; beat: number } {
  const bpb = beatsPerBar(grid.timeSignature)
  const n = Math.floor((seconds - grid.offsetMs / 1000) / beatSeconds(grid) + 1e-6)
  return { bar: Math.floor(n / bpb) + 1, beat: mod(n, bpb) + 1 }
}

export function sameGrid(a: BeatGrid, b: BeatGrid): boolean {
  return (
    a.bpm === b.bpm &&
    a.offsetMs === b.offsetMs &&
    a.timeSignature === b.timeSignature &&
    a.countIn === b.countIn
  )
}
