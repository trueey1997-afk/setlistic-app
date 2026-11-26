import type { BeatGrid } from '@shared/types'
import { beatIndexFrom, beatSeconds, beatsPerBar, mod } from '@shared/beatGrid'

/**
 * Where the stem transport is: song second `offset` plays at AudioContext time `startedAt`,
 * and clicks stop at song second `until` (the loop's B, or the end of the song).
 */
export interface TransportClock {
  startedAt: number
  offset: number
  until: number
}

/** Seconds of clicks booked on the audio clock ahead of time ("A Tale of Two Clocks"). */
const LOOKAHEAD = 0.12
/** How often the JS timer tops the booking up. Jitter here never reaches the audio. */
const TICK_MS = 25
/** Click sounds the player can pick. */
export const METRONOME_SOUNDS = ['click', 'wood', 'beep', 'cowbell'] as const
export type MetronomeSound = (typeof METRONOME_SOUNDS)[number]

/** Default click level, 0–1 */
export const DEFAULT_METRONOME_VOLUME = 0.7

/**
 * One synthesized voice per sound. Every partial shares one envelope; `filter` (if any) is a
 * band-pass in front of it. Downbeats play `downbeatRatio` higher and at full level.
 */
interface Voice {
  type: OscillatorType
  /** Partials in Hz for a normal beat */
  hz: number[]
  downbeatRatio: number
  /** Seconds from attack to silence */
  length: number
  /** Peak level of a normal beat (downbeat is 1) */
  beatLevel: number
  filter?: { hz: number; q: number }
  /** Pitch drop over the note, as a ratio of the start (wood's "tok") */
  drop?: number
}

const VOICES: Record<MetronomeSound, Voice> = {
  // Bright sine ping: A6 on the downbeat, D6 on the others
  click: { type: 'sine', hz: [1175], downbeatRatio: 1760 / 1175, length: 0.045, beatLevel: 0.55 },
  // Short hollow knock with a quick pitch drop, like a wood block
  wood: {
    type: 'triangle',
    hz: [900],
    downbeatRatio: 1.35,
    length: 0.06,
    beatLevel: 0.6,
    filter: { hz: 1100, q: 4 },
    drop: 0.82
  },
  // Plain electronic beep, softened square
  beep: {
    type: 'square',
    hz: [880],
    downbeatRatio: 1.5,
    length: 0.08,
    beatLevel: 0.5,
    filter: { hz: 1400, q: 1 }
  },
  // Two detuned squares through a band-pass: the classic drum-machine cowbell
  cowbell: {
    type: 'square',
    hz: [540, 800],
    downbeatRatio: 1.12,
    length: 0.25,
    beatLevel: 0.6,
    filter: { hz: 800, q: 3 }
  }
}

interface Booked {
  nodes: OscillatorNode[]
  at: number
  /** Context time the sound has fully died away */
  end: number
  countIn: boolean
}

/**
 * Metronome locked to the stems: every click is scheduled with `osc.start(time)` on the same
 * AudioContext clock the stem sources were started on, a little ahead of time, so React
 * renders, GC pauses and timer jitter never shift it. Song time → context time comes from
 * `clock()`, read fresh on every top-up, so seeks and loop jumps only need `start()` again.
 *
 * The owner calls start() whenever the transport (re)starts and stop() when it stops.
 */
export class Metronome {
  private readonly out: GainNode
  private grid: BeatGrid
  private enabled = false
  private voice: Voice = VOICES.click
  private timer: ReturnType<typeof setInterval> | null = null
  /** Next beat to book (0 = bar 1 beat 1) */
  private nextBeat = 0
  private booked: Booked[] = []

  constructor(
    private readonly ctx: AudioContext,
    private readonly clock: () => TransportClock,
    grid: BeatGrid
  ) {
    this.grid = grid
    this.out = ctx.createGain()
    this.out.gain.value = DEFAULT_METRONOME_VOLUME
    this.out.connect(ctx.destination)
  }

  /** New tempo / offset / signature: drops booked clicks and re-books from the playhead. */
  setGrid(grid: BeatGrid): void {
    this.grid = grid
    if (this.timer) this.resync()
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled
    if (this.timer) this.resync()
  }

  /** Click level, 0–1. Smoothed, so dragging a slider doesn't crackle. */
  setVolume(volume: number): void {
    this.out.gain.setTargetAtTime(Math.max(0, Math.min(1, volume)), this.ctx.currentTime, 0.015)
  }

  /** Clicks booked from now on use the new sound (already booked ones keep theirs). */
  setSound(sound: MetronomeSound): void {
    this.voice = VOICES[sound]
  }

  /** Transport started (or jumped): click along from the clock's position. Keeps a count-in. */
  start(): void {
    if (this.timer) clearInterval(this.timer)
    this.resync()
    this.timer = setInterval(() => this.book(), TICK_MS)
  }

  /** Transport stopped: silences everything not yet played, count-in included. */
  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    this.cancel(() => true)
  }

  /**
   * Books one bar of count-in clicks starting no earlier than context time `earliest`, phased
   * so the bar lands on the first grid beat at or after song second `position`. Returns the
   * context time the audio should start at so that beat plays on time.
   */
  scheduleCountIn(position: number, earliest: number): number {
    const beat = beatSeconds(this.grid)
    const bpb = beatsPerBar(this.grid.timeSignature)
    const firstBeat = beatIndexFrom(this.grid, position)
    /** From `position` to that first beat: 0 ≤ lead < one beat */
    const lead = this.grid.offsetMs / 1000 + firstBeat * beat - position
    const landsAt = earliest + bpb * beat
    for (let i = bpb; i >= 1; i--) this.click(landsAt - i * beat, i === bpb, true)
    return landsAt - lead
  }

  dispose(): void {
    this.stop()
    this.out.disconnect()
  }

  /** Forget booked beat clicks and pick up again from where the song is now. */
  private resync(): void {
    this.cancel((b) => !b.countIn)
    const { startedAt, offset } = this.clock()
    // Before startedAt (count-in) the song is still at `offset`
    const songNow = offset + Math.max(0, this.ctx.currentTime - startedAt)
    this.nextBeat = beatIndexFrom(this.grid, songNow)
    this.book()
  }

  /** Books every beat that falls inside the lookahead window. */
  private book(): void {
    const now = this.ctx.currentTime
    this.booked = this.booked.filter((b) => b.end > now)
    if (!this.enabled) return
    const { startedAt, offset, until } = this.clock()
    const beat = beatSeconds(this.grid)
    const origin = this.grid.offsetMs / 1000
    const bpb = beatsPerBar(this.grid.timeSignature)
    for (;;) {
      const songTime = origin + this.nextBeat * beat
      if (songTime >= until) break
      const at = startedAt + (songTime - offset)
      if (at >= now + LOOKAHEAD) break
      // A beat that slipped just behind (e.g. right after a resync) still sounds, a hair late
      if (at >= now - 0.01) this.click(Math.max(at, now), mod(this.nextBeat, bpb) === 0, false)
      this.nextBeat++
    }
  }

  private click(at: number, downbeat: boolean, countIn: boolean): void {
    const ctx = this.ctx
    const v = this.voice
    const end = at + v.length
    const env = ctx.createGain()
    env.gain.setValueAtTime(0.0001, at)
    env.gain.exponentialRampToValueAtTime(downbeat ? 1 : v.beatLevel, at + 0.002)
    env.gain.exponentialRampToValueAtTime(0.0001, end)
    let input: AudioNode = env
    if (v.filter) {
      const bp = ctx.createBiquadFilter()
      bp.type = 'bandpass'
      bp.frequency.value = v.filter.hz * (downbeat ? v.downbeatRatio : 1)
      bp.Q.value = v.filter.q
      bp.connect(env)
      input = bp
    }
    env.connect(this.out)
    const nodes = v.hz.map((hz) => {
      const osc = ctx.createOscillator()
      const f = hz * (downbeat ? v.downbeatRatio : 1)
      osc.type = v.type
      osc.frequency.setValueAtTime(f, at)
      if (v.drop) osc.frequency.exponentialRampToValueAtTime(f * v.drop, end)
      osc.connect(input)
      osc.start(at)
      osc.stop(end + 0.01)
      return osc
    })
    nodes[0].onended = () => {
      input.disconnect()
      env.disconnect()
    }
    this.booked.push({ nodes, at, end, countIn })
  }

  /** Stops booked clicks that haven't started yet and match `which`. */
  private cancel(which: (b: Booked) => boolean): void {
    const now = this.ctx.currentTime
    this.booked = this.booked.filter((b) => {
      if (b.at <= now || !which(b)) return true
      for (const node of b.nodes) {
        try {
          node.stop(0) // Before its start time, so it never sounds
        } catch {
          // Already stopped
        }
      }
      return false
    })
  }
}
