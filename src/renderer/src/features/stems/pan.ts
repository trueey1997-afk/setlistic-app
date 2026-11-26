/** Pan −1…1 → "L35" / "C" / "R20" */
export function formatPan(pan: number): string {
  const p = Math.round(pan * 100)
  return p === 0 ? 'C' : p < 0 ? `L${-p}` : `R${p}`
}
