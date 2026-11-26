import { useEffect, useRef } from 'react'
import { Box, chakra, type BoxProps } from '@chakra-ui/react'
import { formatPan } from './pan'

const Path = chakra('path')
const Circle = chakra('circle')

/** Knob travel either side of center (degrees, 0 = straight up) */
const SWEEP = 135
/** Pixels of vertical drag for the full left-to-right travel (Shift: 4× finer) */
const DRAG_RANGE = 120
/** Values this close to center snap to center */
const SNAP = 0.03
const KEY_STEP = 0.05

const clamp = (v: number): number => Math.max(-1, Math.min(1, v))
const snap = (v: number): number => (Math.abs(v) <= SNAP ? 0 : Math.round(v * 100) / 100)

/** Point on a circle of radius r around (50, 50); 0° is up, clockwise is positive. */
function point(deg: number, r: number): string {
  const rad = (deg * Math.PI) / 180
  return `${(50 + r * Math.sin(rad)).toFixed(2)} ${(50 - r * Math.cos(rad)).toFixed(2)}`
}

function arc(from: number, to: number, r: number): string {
  const large = Math.abs(to - from) > 180 ? 1 : 0
  const sweep = to > from ? 1 : 0
  return `M ${point(from, r)} A ${r} ${r} 0 ${large} ${sweep} ${point(to, r)}`
}

/**
 * Round pan knob. The colored arc grows from the top toward the side the sound goes.
 * Drag up / right to pan right, down / left to pan left (Shift: fine), scroll the wheel,
 * or use ←/→ (Home = hard left, End = hard right). Double-click puts it back to center.
 */
export function PanKnob({
  label,
  colorPalette,
  pan,
  onChange,
  size = '9',
  ...rest
}: {
  label: string
  colorPalette: string
  pan: number
  onChange: (pan: number) => void
  /** Chakra size token for the knob's width and height */
  size?: BoxProps['boxSize']
} & Omit<BoxProps, 'onChange'>): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; y: number; start: number } | null>(null)
  // The wheel listener is added once; it reads the latest value and callback from here
  const latest = useRef({ pan, onChange })
  useEffect(() => {
    latest.current = { pan, onChange }
  })

  // Native, non-passive, so scrolling over the knob turns it instead of scrolling the page
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const onWheel = (e: WheelEvent): void => {
      e.preventDefault()
      const { pan, onChange } = latest.current
      onChange(snap(clamp(pan + (e.deltaY < 0 ? KEY_STEP : -KEY_STEP))))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  function onPointerDown(e: React.PointerEvent): void {
    if (e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { x: e.clientX, y: e.clientY, start: pan }
  }

  function onPointerMove(e: React.PointerEvent): void {
    const d = drag.current
    if (!d) return
    const moved = d.y - e.clientY + (e.clientX - d.x)
    const scale = (e.shiftKey ? 0.25 : 1) * (2 / DRAG_RANGE)
    onChange(snap(clamp(d.start + moved * scale)))
  }

  function onPointerUp(): void {
    drag.current = null
  }

  function onKeyDown(e: React.KeyboardEvent): void {
    const step = e.shiftKey ? 0.01 : KEY_STEP
    let next: number | null = null
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') next = pan + step
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') next = pan - step
    else if (e.key === 'Home') next = -1
    else if (e.key === 'End') next = 1
    else if (e.key === 'Delete' || e.key === 'Backspace') next = 0
    if (next === null) return
    e.preventDefault()
    onChange(snap(clamp(next)))
  }

  const angle = pan * SWEEP

  return (
    <Box
      ref={ref}
      role="slider"
      tabIndex={0}
      aria-label={`แพนซ้าย–ขวา ${label}`}
      aria-valuemin={-100}
      aria-valuemax={100}
      aria-valuenow={Math.round(pan * 100)}
      aria-valuetext={formatPan(pan)}
      title={`แพน ${formatPan(pan)} · ลากขึ้น/ลง หรือเลื่อนล้อเมาส์ (ดับเบิลคลิกเพื่อกลับกลาง)`}
      boxSize={size}
      flexShrink={0}
      cursor="ns-resize"
      touchAction="none"
      userSelect="none"
      rounded="full"
      outline="none"
      _focusVisible={{ boxShadow: '0 0 0 2px var(--chakra-colors-focus-ring)' }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDoubleClick={() => onChange(0)}
      onKeyDown={onKeyDown}
      {...rest}
    >
      <svg viewBox="0 0 100 100" width="100%" height="100%" aria-hidden>
        {/* Track */}
        <Path
          d={arc(-SWEEP, SWEEP, 42)}
          fill="none"
          stroke="border"
          strokeWidth="10"
          strokeLinecap="round"
        />
        {/* Amount, from center outward */}
        {pan !== 0 && (
          <Path
            d={arc(0, angle, 42)}
            fill="none"
            stroke={`${colorPalette}.solid`}
            strokeWidth="10"
            strokeLinecap="round"
          />
        )}
        {/* Center tick */}
        <Path d={`M ${point(0, 49)} L ${point(0, 35)}`} stroke="fg.muted" strokeWidth="3" />
        {/* Cap */}
        <Circle cx="50" cy="50" r="28" fill="bg.panel" stroke="border" strokeWidth="2" />
        {/* Pointer */}
        <Path
          d={`M ${point(angle, 8)} L ${point(angle, 24)}`}
          stroke={pan === 0 ? 'fg.default' : `${colorPalette}.solid`}
          strokeWidth="7"
          strokeLinecap="round"
        />
      </svg>
    </Box>
  )
}
