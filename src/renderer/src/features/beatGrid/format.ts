/** Seconds as m:ss.mmm, for lining things up by ear and eye (e.g. 1:02.345). */
export function formatPrecise(seconds: number): string {
  const sign = seconds < 0 ? '−' : ''
  const ms = Math.round(Math.abs(seconds) * 1000)
  const m = Math.floor(ms / 60_000)
  const s = Math.floor((ms % 60_000) / 1000)
  return `${sign}${m}:${String(s).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`
}
