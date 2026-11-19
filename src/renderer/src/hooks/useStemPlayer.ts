import { useCallback, useEffect, useRef, useState } from 'react'
import { STEM_NAMES, type BeatGrid, type StemName } from '@shared/types'
import { defaultGrid } from '@shared/beatGrid'
import { Metronome } from '@renderer/audio/metronome'

export interface StemMix {
  /** Linear gain: 0 = silent, 1 = as recorded (0 dB), up to 2 (+6 dB) */
  volume: number
  muted: boolean
  solo: boolean
}

const DEFAULT_MIX = Object.fromEntries(
  STEM_NAMES.map((n) => [n, { volume: 1, muted: false, solo: false }])
) as Record<StemName, StemMix>

/** Master volume a new mixer starts at (0–1). */
export const DEFAULT_MASTER_VOLUME = 0.8

/** A–B loop region, in seconds (a < b). */
export interface LoopRegion {
  a: number
  b: number
}

/** Number of bars in `peaks` (the waveform overview). */
export const PEAK_COUNT = 160

/** Loudest sample of the mixed-down stems in each of PEAK_COUNT slices, scaled so the max is 1. */
function computePeaks(buffers: AudioBuffer[], duration: number): number[] {
  const peaks = new Array<number>(PEAK_COUNT).fill(0)
  for (const buffer of buffers) {
    const data = buffer.getChannelData(0)
    const perSlice = (buffer.sampleRate * duration) / PEAK_COUNT
    // Every 32nd sample is plenty for an overview and keeps a 6-stem song well under 100ms
    for (let i = 0; i < data.length; i += 32) {
      const slice = Math.min(PEAK_COUNT - 1, Math.floor(i / perSlice))
      const v = Math.abs(data[i])
      if (v > peaks[slice]) peaks[slice] = v
    }
  }
  const max = Math.max(...peaks) || 1
  return peaks.map((p) => p / max)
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

/**
 * Plays several stems in perfect sync with Web Audio: every stem is decoded into memory and
 * started on the same AudioContext clock, each through its own gain (volume / mute / solo),
 * then all through one master gain. Stems load on the first play. Remount (change `key`)
 * when the stem files change. With a loop region set, playback that reaches B jumps back to A.
 *
 * The metronome clicks on the same AudioContext clock as the stems (see audio/metronome.ts),
 * following the beat grid passed to setGrid; with the grid's count-in on, play() clicks one
 * bar before the stems come in.
 */
export function useStemPlayer(stems: { name: StemName; url: string }[]): StemPlayer {
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle')
  const [error, setError] = useState<string | null>(null)
  const [loadedCount, setLoadedCount] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [position, setPosition] = useState(0)
  const [duration, setDuration] = useState(0)
  const [mix, setMixState] = useState(DEFAULT_MIX)
  const [masterVolume, setMasterVolume] = useState(DEFAULT_MASTER_VOLUME)
  const [peaks, setPeaks] = useState<number[]>([])
  const [loop, setLoopState] = useState<LoopRegion | null>(null)
  /** Read by the playhead loop each frame without restarting it */
  const loopRef = useRef<LoopRegion | null>(null)
  const [metronomeOn, setMetronomeOnState] = useState(false)
  const metronomeOnRef = useRef(false)
  const gridRef = useRef<BeatGrid>(defaultGrid(null))
  const metronomeRef = useRef<Metronome | null>(null)
  const durationRef = useRef(0)

  const ctxRef = useRef<AudioContext | null>(null)
  const masterRef = useRef<GainNode | null>(null)
  const buffersRef = useRef<{ name: StemName; buffer: AudioBuffer; gain: GainNode }[]>([])
  const sourcesRef = useRef<AudioBufferSourceNode[]>([])
  /** Context time when playback started, and the song position it started from. */
  const clockRef = useRef({ startedAt: 0, offset: 0 })
  const positionRef = useRef(0)

  const stopSources = useCallback(() => {
    metronomeRef.current?.stop()
    for (const s of sourcesRef.current) {
      try {
        s.stop()
      } catch {
        // Already stopped
      }
      s.disconnect()
    }
    sourcesRef.current = []
  }, [])

  /** The load in progress, so a second caller (▶ while the grid editor loads) waits for it */
  const loadingRef = useRef<Promise<boolean> | null>(null)

  const load = useCallback((): Promise<boolean> => {
    if (buffersRef.current.length) return Promise.resolve(true)
    loadingRef.current ??= decode().finally(() => (loadingRef.current = null))
    return loadingRef.current

    async function decode(): Promise<boolean> {
      setStatus('loading')
      setLoadedCount(0)
      try {
        const ctx = ctxRef.current ?? new AudioContext()
        ctxRef.current = ctx
        if (!masterRef.current) {
          masterRef.current = ctx.createGain()
          masterRef.current.gain.value = masterVolume
          masterRef.current.connect(ctx.destination)
        }
        const master = masterRef.current
        if (!metronomeRef.current) {
          const metronome = new Metronome(
            ctx,
            () => {
              const { startedAt, offset } = clockRef.current
              const region = loopRef.current
              return {
                startedAt,
                offset,
                until: region && offset < region.b ? region.b : durationRef.current
              }
            },
            gridRef.current
          )
          metronome.setEnabled(metronomeOnRef.current)
          metronomeRef.current = metronome
        }
        const loaded = await Promise.all(
          stems.map(async ({ name, url }) => {
            const res = await fetch(url)
            if (!res.ok) throw new Error(`โหลด ${name} ไม่ได้`)
            const buffer = await ctx.decodeAudioData(await res.arrayBuffer())
            setLoadedCount((n) => n + 1)
            const gain = ctx.createGain()
            gain.connect(master)
            return { name, buffer, gain }
          })
        )
        buffersRef.current = loaded
        const length = Math.max(...loaded.map((l) => l.buffer.duration))
        durationRef.current = length
        setDuration(length)
        setPeaks(
          computePeaks(
            loaded.map((l) => l.buffer),
            length
          )
        )
        setStatus('ready')
        return true
      } catch (err) {
        setError((err as Error).message)
        setStatus('error')
        return false
      }
    }
    // masterVolume only seeds a new master gain; later changes go through the effect below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stems])

  /** Starts every stem at song second `offset`; with `countIn`, one bar of clicks first. */
  const startAt = useCallback(
    (offset: number, countIn = false) => {
      const ctx = ctxRef.current
      if (!ctx) return
      stopSources()
      const metronome = metronomeRef.current
      let when = ctx.currentTime + 0.05 // Small lead so all sources start on the same tick
      if (countIn && metronome) when = metronome.scheduleCountIn(offset, when)
      sourcesRef.current = buffersRef.current.map(({ buffer, gain }) => {
        const source = ctx.createBufferSource()
        source.buffer = buffer
        source.connect(gain)
        source.start(when, Math.min(offset, buffer.duration))
        return source
      })
      clockRef.current = { startedAt: when, offset }
      metronome?.start()
    },
    [stopSources]
  )

  const play = useCallback(async () => {
    if (!(await load())) return
    const ctx = ctxRef.current!
    if (ctx.state === 'suspended') await ctx.resume()
    const from = positionRef.current >= duration - 0.05 ? 0 : positionRef.current
    startAt(from, gridRef.current.countIn)
    setPlaying(true)
  }, [load, startAt, duration])

  const pause = useCallback(() => {
    stopSources()
    setPlaying(false)
  }, [stopSources])

  const seek = useCallback(
    (seconds: number) => {
      positionRef.current = seconds
      setPosition(seconds)
      if (playing) startAt(seconds)
    },
    [playing, startAt]
  )

  const setMix = useCallback((name: StemName, patch: Partial<StemMix>) => {
    setMixState((m) => ({ ...m, [name]: { ...m[name], ...patch } }))
  }, [])

  const setLoop = useCallback((next: LoopRegion | null) => {
    loopRef.current = next
    setLoopState(next)
  }, [])

  const getBuffer = useCallback(
    (name: StemName) => buffersRef.current.find((b) => b.name === name)?.buffer ?? null,
    []
  )

  const setMetronomeOn = useCallback((on: boolean) => {
    metronomeOnRef.current = on
    setMetronomeOnState(on)
    metronomeRef.current?.setEnabled(on)
  }, [])

  const setGrid = useCallback((grid: BeatGrid) => {
    gridRef.current = grid
    metronomeRef.current?.setGrid(grid)
  }, [])

  // Apply volume / mute / solo to the gains
  useEffect(() => {
    const anySolo = STEM_NAMES.some((n) => mix[n].solo)
    const ctx = ctxRef.current
    for (const { name, gain } of buffersRef.current) {
      const m = mix[name]
      const audible = anySolo ? m.solo : !m.muted
      gain.gain.setTargetAtTime(audible ? m.volume : 0, ctx?.currentTime ?? 0, 0.015)
    }
  }, [mix, status])

  // Apply the master volume (smoothed, so dragging the slider doesn't click)
  useEffect(() => {
    const master = masterRef.current
    if (!master) return
    master.gain.setTargetAtTime(masterVolume, ctxRef.current?.currentTime ?? 0, 0.015)
  }, [masterVolume, status])

  // Move the playhead while playing; stop at the end
  useEffect(() => {
    if (!playing) return
    let frame = 0
    const tick = (): void => {
      const ctx = ctxRef.current!
      const { startedAt, offset } = clockRef.current
      const now = offset + Math.max(0, ctx.currentTime - startedAt)
      const region = loopRef.current
      // Only when this run started before B: playing on from past B (or seeking there) is fine
      if (region && offset < region.b && now >= region.b) {
        startAt(region.a)
        positionRef.current = region.a
        setPosition(region.a)
        frame = requestAnimationFrame(tick)
        return
      }
      if (now >= duration) {
        stopSources()
        positionRef.current = duration
        setPosition(duration)
        setPlaying(false)
        return
      }
      positionRef.current = now
      setPosition(now)
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [playing, duration, stopSources, startAt])

  useEffect(
    () => () => {
      stopSources()
      metronomeRef.current?.dispose()
      ctxRef.current?.close()
    },
    [stopSources]
  )

  return {
    status,
    error,
    loadedCount,
    playing,
    position,
    duration,
    mix,
    masterVolume,
    peaks,
    loop,
    play,
    pause,
    seek,
    setMix,
    setMasterVolume,
    setLoop,
    load,
    getBuffer,
    metronomeOn,
    setMetronomeOn,
    setGrid
  }
}
