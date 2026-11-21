import type { BeatGrid, StemName } from '@shared/types'

/**
 * Shape of the multi-stem player (implemented by features/stems/useStemPlayer). Lives here,
 * outside any feature, so features that only drive a player (beatGrid) don't depend on stems.
 */

export interface StemMix {
  /** Linear gain: 0 = silent, 1 = as recorded (0 dB), up to 2 (+6 dB) */
  volume: number
  muted: boolean
  solo: boolean
}

/** A–B loop region, in seconds (a < b). */
export interface LoopRegion {
  a: number
  b: number
}

export interface StemPlayer {
  status: 'idle' | 'loading' | 'ready' | 'error'
  error: string | null
  loadedCount: number
  playing: boolean
  position: number
  duration: number
  mix: Record<StemName, StemMix>
  /** 0–1, applied after the per-stem mix */
  masterVolume: number
  /** Waveform overview (PEAK_COUNT values, 0–1) once loaded; empty before */
  peaks: number[]
  loop: LoopRegion | null
  play: () => Promise<void>
  pause: () => void
  seek: (seconds: number) => void
  setMix: (name: StemName, patch: Partial<StemMix>) => void
  setMasterVolume: (volume: number) => void
  setLoop: (loop: LoopRegion | null) => void
  /** Decodes the stems without playing (play() does this too) */
  load: () => Promise<boolean>
  /** A decoded stem, once loaded (for detailed waveforms) */
  getBuffer: (name: StemName) => AudioBuffer | null
  metronomeOn: boolean
  setMetronomeOn: (on: boolean) => void
  /** Tempo map the metronome and count-in follow; applies at once, even mid-playback */
  setGrid: (grid: BeatGrid) => void
}
