import { useCallback, useRef, useState } from 'react'
import { clampBpm } from '@shared/beatGrid'

const TAP_RESET_MS = 2000
const TAP_WINDOW = 8

/**
 * Tap tempo: the average of the last (up to 8) intervals. A pause over 2 s starts over.
 * Returns the tap function and how many taps are in the current run.
 */
export function useTapTempo(onTempo: (bpm: number) => void): [() => void, number] {
  const taps = useRef<number[]>([])
  const [count, setCount] = useState(0)
  const tap = useCallback(() => {
    const now = performance.now()
    const list = taps.current
    if (list.length && now - list[list.length - 1] > TAP_RESET_MS) list.length = 0
    list.push(now)
    if (list.length > TAP_WINDOW) list.shift()
    setCount(list.length)
    if (list.length >= 2) {
      const interval = (list[list.length - 1] - list[0]) / (list.length - 1)
      onTempo(clampBpm(60_000 / interval))
    }
  }, [onTempo])
  return [tap, count]
}
