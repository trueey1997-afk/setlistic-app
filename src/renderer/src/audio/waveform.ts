/** Samples per bucket in the peak overview (~2.9 ms at 44.1 kHz). */
const BUCKET = 128

/** Peak data for drawing one stem at any zoom: per-bucket peaks, plus the raw samples. */
export interface WavePeaks {
  sampleRate: number
  duration: number
  /** Loudest |sample| of each BUCKET samples, across channels */
  buckets: Float32Array
  /** Raw channel data (≤ 2), read when zoomed in past one bucket per pixel */
  channels: Float32Array[]
  /** Loudest bucket, for normalising the lane height */
  max: number
}

export function buildPeaks(buffer: AudioBuffer): WavePeaks {
  const channels = Array.from({ length: Math.min(2, buffer.numberOfChannels) }, (_, i) =>
    buffer.getChannelData(i)
  )
  const buckets = new Float32Array(Math.ceil(buffer.length / BUCKET))
  for (const data of channels) {
    for (let b = 0, i = 0; b < buckets.length; b++) {
      let peak = buckets[b]
      for (const end = Math.min(data.length, i + BUCKET); i < end; i++) {
        const v = data[i] < 0 ? -data[i] : data[i]
        if (v > peak) peak = v
      }
      buckets[b] = peak
    }
  }
  let max = 0
  for (const v of buckets) if (v > max) max = v
  return { sampleRate: buffer.sampleRate, duration: buffer.duration, buckets, channels, max }
}

/** Loudest |sample| between sample indexes s0 (inclusive) and s1 (exclusive). */
function peakBetween(p: WavePeaks, s0: number, s1: number): number {
  let peak = 0
  if (s1 - s0 >= BUCKET) {
    const end = Math.min(p.buckets.length, Math.ceil(s1 / BUCKET))
    for (let b = Math.floor(s0 / BUCKET); b < end; b++) if (p.buckets[b] > peak) peak = p.buckets[b]
    return peak
  }
  for (const data of p.channels) {
    const end = Math.min(data.length, s1)
    for (let s = s0; s < end; s++) {
      const v = data[s] < 0 ? -data[s] : data[s]
      if (v > peak) peak = v
    }
  }
  return peak
}

/**
 * Draws a mirrored peak waveform into a canvas (sized in device pixels), one column per
 * device pixel, so kick / snare / bass attacks stay sharp at every zoom level.
 */
export function drawWaveform(
  g: CanvasRenderingContext2D,
  p: WavePeaks,
  view: { start: number; pxPerSec: number },
  dpr: number,
  color: string
): void {
  const { width, height } = g.canvas
  g.clearRect(0, 0, width, height)
  const mid = height / 2
  g.fillStyle = color
  g.globalAlpha = 0.25
  g.fillRect(0, Math.round(mid), width, Math.max(1, Math.round(dpr / 2)))
  g.globalAlpha = 1
  const scale = (mid - 2 * dpr) / (p.max || 1)
  const perPx = 1 / (view.pxPerSec * dpr)
  for (let x = 0; x < width; x++) {
    const t0 = view.start + x * perPx
    if (t0 >= p.duration) break
    if (t0 + perPx <= 0) continue
    const s0 = Math.max(0, Math.floor(t0 * p.sampleRate))
    const s1 = Math.max(s0 + 1, Math.floor((t0 + perPx) * p.sampleRate))
    const y = Math.max(dpr / 2, peakBetween(p, s0, s1) * scale)
    g.fillRect(x, mid - y, 1, y * 2)
  }
}

/**
 * The strongest attack (largest jump in level between 1 ms frames) within `window` seconds of
 * `seconds`, or `seconds` itself if there's nothing that looks like a hit.
 */
export function findOnset(p: WavePeaks, seconds: number, window = 0.03): number {
  const frame = Math.max(1, Math.round(p.sampleRate / 1000))
  const first = Math.max(1, Math.floor(((seconds - window) * p.sampleRate) / frame))
  const last = Math.floor(((seconds + window) * p.sampleRate) / frame)
  let previous = peakBetween(p, (first - 1) * frame, first * frame)
  let best = 0
  let bestFrame = -1
  for (let f = first; f <= last; f++) {
    const level = peakBetween(p, f * frame, (f + 1) * frame)
    const rise = level - previous
    if (rise > best) {
      best = rise
      bestFrame = f
    }
    previous = level
  }
  // Ignore wiggles in quiet passages: a hit jumps by at least 15% of the stem's loudest peak
  if (bestFrame < 0 || best < p.max * 0.15) return seconds
  return (bestFrame * frame) / p.sampleRate
}
