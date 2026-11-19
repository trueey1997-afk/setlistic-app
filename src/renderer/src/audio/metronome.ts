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
const CLICK_LENGTH = 0.045
const DOWNBEAT_HZ = 1760 // A6
const BEAT_HZ = 1175 // D6
const DEFAULT_VOLUME = 0.7

interface Booked {
  node: OscillatorNode
  at: number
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
    this.out.gain.value = DEFAULT_VOLUME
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
    this.booked = this.booked.filter((b) => b.at + CLICK_LENGTH > now)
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
    const osc = ctx.createOscillator()
    const env = ctx.createGain()
    osc.frequency.value = downbeat ? DOWNBEAT_HZ : BEAT_HZ
    env.gain.setValueAtTime(0.0001, at)
    env.gain.exponentialRampToValueAtTime(downbeat ? 1 : 0.55, at + 0.002)
    env.gain.exponentialRampToValueAtTime(0.0001, at + CLICK_LENGTH)
    osc.connect(env).connect(this.out)
    osc.start(at)
    osc.stop(at + CLICK_LENGTH + 0.01)
    osc.onended = () => env.disconnect()
    this.booked.push({ node: osc, at, countIn })
  }

  /** Stops booked clicks that haven't started yet and match `which`. */
  private cancel(which: (b: Booked) => boolean): void {
    const now = this.ctx.currentTime
    this.booked = this.booked.filter((b) => {
      if (b.at <= now || !which(b)) return true
      try {
        b.node.stop(0) // Before its start time, so it never sounds
      } catch {
        // Already stopped
      }
      return false
    })
  }
}
