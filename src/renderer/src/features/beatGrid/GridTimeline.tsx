import {
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState
} from 'react'
import { Box, Button, Flex, Grid, HStack, IconButton, Stack, Text } from '@chakra-ui/react'
import { ZoomIn, ZoomOut } from 'lucide-react'
import { STEM_LABEL, type BeatGrid, type StemName } from '@shared/types'
import { barBeatAt, beatSeconds, beatsPerBar, mod } from '@shared/beatGrid'
import type { LoopRegion, StemMix } from '@renderer/audio/stemPlayerTypes'
import { drawWaveform, type WavePeaks } from '@renderer/audio/waveform'
import { dawButton } from './styles'
import { formatPrecise } from './format'

const RULER_H = 28
const LANE_H = 112
const HEADER_W = '9rem'
/** Most zoomed in: 1 px ≈ 0.25 ms */
const MAX_PX_PER_SEC = 4000
const ZOOM_STEP = 1.5
/** Bars shown when the editor opens */
const INITIAL_BARS = 4

/** Theme palette per lane (the same as the mixer's stem colors). */
const LANE_COLOR: Partial<Record<StemName, string>> = {
  drums: 'stemDrums.solid',
  bass: 'stemBass.solid',
  vocals: 'stemVocals.solid',
  guitar: 'stemGuitar.solid',
  piano: 'stemPiano.solid',
  other: 'stemOther.solid'
}

export interface GridTimelineHandle {
  zoomIn: () => void
  zoomOut: () => void
  /** Moves the audio `deltaMs` later against a grid that stays still on screen */
  slip: (deltaMs: number) => void
}

/** Track drag with Shift held moves this much per pixel of mouse travel, for fine alignment. */
const FINE_DRAG = 0.25

interface View {
  /** Song second at the left edge */
  start: number
  pxPerSec: number
}

/** A theme token's current value, for drawing on canvas (e.g. "daw.neon"). */
function tokenValue(el: Element, token: string): string {
  const name = token.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`).replace(/\./g, '-')
  return getComputedStyle(el).getPropertyValue(`--chakra-colors-${name}`).trim() || '#888'
}

/** Next / previous beat (or bar, with `beats` = beats per bar) from `seconds`. */
function stepOnGrid(grid: BeatGrid, seconds: number, direction: 1 | -1, beats: number): number {
  const unit = beatSeconds(grid) * beats
  const origin = grid.offsetMs / 1000
  const n = (seconds - origin) / unit
  const k = direction > 0 ? Math.floor(n + 1e-6) + 1 : Math.ceil(n - 1e-6) - 1
  return origin + k * unit
}

/**
 * Multi-track waveform with the beat grid on top: a bar ruler, one lane per stem (peak
 * waveforms drawn per device pixel so transients stay crisp), downbeats in neon yellow,
 * beats as faint lines, and a draggable playhead.
 *
 * Mouse: click / drag to move the playhead, wheel to scroll, Ctrl+wheel to zoom at the
 * pointer. Keyboard (timeline focused): ←/→ one beat, Shift one bar, Home to the start.
 *
 * With `moveTrack`, dragging a lane slides the audio under a grid that stays put (Shift for
 * fine moves); the ruler still moves the playhead. Underneath it's the same offset change as
 * moving the grid the other way, with the view scrolled to match.
 */
export function GridTimeline({
  ref,
  grid,
  position,
  duration,
  playing,
  lanes,
  mix,
  onMix,
  loop,
  loadingLabel,
  onSeek,
  moveTrack,
  onSlip
}: {
  ref?: React.Ref<GridTimelineHandle>
  /** Dragging a lane moves the track (else it moves the playhead) */
  moveTrack: boolean
  /** The track moved `deltaMs` later relative to the grid */
  onSlip: (deltaMs: number) => void
  grid: BeatGrid
  position: number
  duration: number
  playing: boolean
  /** Lanes top to bottom; `peaks` is null until the stem is decoded */
  lanes: { name: StemName; peaks: WavePeaks | null }[]
  mix: Record<StemName, StemMix>
  onMix: (name: StemName, patch: Partial<StemMix>) => void
  loop: LoopRegion | null
  /** Shown in the lanes while the audio loads */
  loadingLabel: string
  onSeek: (seconds: number) => void
}): React.JSX.Element {
  const areaRef = useRef<HTMLDivElement>(null)
  const overlayRef = useRef<HTMLCanvasElement>(null)
  const laneRefs = useRef<(HTMLCanvasElement | null)[]>([])
  const scrollerRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  /** The view the person scrolled / zoomed to; null = the opening view */
  const [chosen, setChosen] = useState<View | null>(null)
  /** Playhead while it's being dragged (seeking a playing song restarts every stem) */
  const [scrub, setScrub] = useState<number | null>(null)
  /** Where the playhead was when the editor opened: the first view frames it */
  const [openedAt] = useState(position)
  /** Track being dragged: where the pointer went down, and how far the audio has moved (px) */
  const [slipDrag, setSlipDrag] = useState<{ fromX: number; px: number } | null>(null)
  const head = scrub ?? position
  const bar = beatSeconds(grid) * beatsPerBar(grid.timeSignature)

  /**
   * Any view, fitted to the area: zoom between whole-song and MAX, scrolling up to half a
   * screen past either end (room to slide the track's first / last hit onto the grid).
   */
  const fit = useCallback(
    (v: View): View => {
      const px = Math.min(MAX_PX_PER_SEC, Math.max(width / Math.max(1, duration), v.pxPerSec))
      const span = width / px
      return {
        start: Math.max(-span / 2, Math.min(v.start, duration - span / 2)),
        pxPerSec: px
      }
    },
    [width, duration]
  )

  // Derived, so resizing the window or a late duration never needs a correcting re-render
  const view = useMemo<View | null>(() => {
    if (!width || !duration) return null
    return fit(chosen ?? { start: openedAt - bar / 2, pxPerSec: width / (INITIAL_BARS * bar) })
  }, [chosen, width, duration, openedAt, bar, fit])

  // Page along with the playhead while playing (state from the previous render, React-style)
  if (view && playing && scrub === null && !slipDrag) {
    const span = width / view.pxPerSec
    const x = position - view.start
    if (x < 0 || x > span * 0.9) {
      const next = fit({ start: position - span * 0.1, pxPerSec: view.pxPerSec })
      // On the song's last screen the page can't move further: don't set it again (render loop)
      if (Math.abs(next.start - view.start) > 1e-6) setChosen(next)
    }
  }

  /** Zoom by `factor`, keeping the song time under area-x `anchor` (px) still. */
  function zoomAt(factor: number, anchor?: number): void {
    if (!view) return
    // Default anchor: the playhead when it's on screen, else the middle
    const headX = (head - view.start) * view.pxPerSec
    const x = anchor ?? (headX >= 0 && headX <= width ? headX : width / 2)
    const t = view.start + x / view.pxPerSec
    const px = fit({ start: 0, pxPerSec: view.pxPerSec * factor }).pxPerSec
    setChosen(fit({ start: t - x / px, pxPerSec: px }))
  }

  function scrollTo(start: number): void {
    if (view) setChosen(fit({ start, pxPerSec: view.pxPerSec }))
  }

  /** Track `deltaMs` later: the grid moves back by as much in song time, the view follows it */
  function slip(deltaMs: number): void {
    if (view) setChosen(fit({ start: view.start - deltaMs / 1000, pxPerSec: view.pxPerSec }))
    onSlip(deltaMs)
  }

  useImperativeHandle(ref, () => ({
    zoomIn: () => zoomAt(ZOOM_STEP),
    zoomOut: () => zoomAt(1 / ZOOM_STEP),
    slip
  }))

  // Track the drawing area's width
  useEffect(() => {
    const el = areaRef.current
    if (!el) return
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // Wheel: scroll, Ctrl/⌘+wheel: zoom at the pointer. Bound once (non-passive, to keep the
  // page still); it calls the latest handler, which sees this render's view.
  const onWheel = useRef<(e: WheelEvent) => void>(() => {})
  useLayoutEffect(() => {
    onWheel.current = (e) => {
      e.preventDefault()
      if (!view) return
      if (e.ctrlKey || e.metaKey) {
        const x = e.clientX - areaRef.current!.getBoundingClientRect().left
        zoomAt(e.deltaY < 0 ? 1.25 : 0.8, x)
      } else scrollTo(view.start + (e.deltaX || e.deltaY) / view.pxPerSec)
    }
  })
  useEffect(() => {
    const el = areaRef.current
    if (!el) return
    const listener = (e: WheelEvent): void => onWheel.current(e)
    el.addEventListener('wheel', listener, { passive: false })
    return () => el.removeEventListener('wheel', listener)
  }, [])

  // Scrollbar follows the view
  useEffect(() => {
    const s = scrollerRef.current
    if (!s || !view) return
    // A scrollbar can't go below 0; a view slid before the song's start just shows it at 0
    const want = Math.max(0, view.start * view.pxPerSec)
    if (Math.abs(s.scrollLeft - want) > 1) s.scrollLeft = want
  }, [view])

  function onScrollbar(): void {
    const s = scrollerRef.current
    if (s && view && Math.abs(Math.max(0, view.start * view.pxPerSec) - s.scrollLeft) > 1)
      scrollTo(s.scrollLeft / view.pxPerSec)
  }

  // Waveforms: only when the view, size or audio changes (never per playback frame)
  useEffect(() => {
    const area = areaRef.current
    if (!view || !width || !area) return
    const dpr = window.devicePixelRatio || 1
    lanes.forEach((lane, i) => {
      const canvas = laneRefs.current[i]
      if (!canvas || !lane.peaks) return
      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(LANE_H * dpr)
      const g = canvas.getContext('2d')
      if (g) drawWaveform(g, lane.peaks, view, dpr, tokenValue(area, LANE_COLOR[lane.name]!))
    })
  }, [view, width, lanes])

  // Ruler, beat grid, loop region
  useEffect(() => {
    const canvas = overlayRef.current
    const area = areaRef.current
    if (!view || !width || !canvas || !area) return
    const dpr = window.devicePixelRatio || 1
    canvas.width = Math.round(width * dpr)
    canvas.height = Math.round((RULER_H + LANE_H * lanes.length) * dpr)
    const g = canvas.getContext('2d')
    if (!g) return
    drawGrid(g, { grid, view, dpr, duration, loop, area })
  }, [view, width, grid, duration, loop, lanes.length])

  // ── Pointer: click / drag anywhere to move the playhead ──

  function timeAt(clientX: number): number {
    const rect = areaRef.current!.getBoundingClientRect()
    const t = view!.start + (clientX - rect.left) / view!.pxPerSec
    return Math.max(0, Math.min(duration, t))
  }

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>): void {
    if (!view || e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    e.currentTarget.focus()
    const y = e.clientY - e.currentTarget.getBoundingClientRect().top
    if (moveTrack && y > RULER_H) {
      setSlipDrag({ fromX: e.clientX, px: 0 })
      return
    }
    const t = timeAt(e.clientX)
    setScrub(t)
    if (!playing) onSeek(t)
  }

  function onPointerMove(e: React.PointerEvent<HTMLDivElement>): void {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
    if (slipDrag) {
      const px = (e.clientX - slipDrag.fromX) * (e.shiftKey ? FINE_DRAG : 1)
      setSlipDrag({ ...slipDrag, px })
      return
    }
    if (scrub === null) return
    const t = timeAt(e.clientX)
    setScrub(t)
    if (!playing) onSeek(t)
  }

  function onPointerUp(): void {
    if (slipDrag) {
      // Whole tenths of a ms, the precision the grid is stored at
      const ms = view ? Math.round((slipDrag.px / view.pxPerSec) * 10_000) / 10 : 0
      if (ms) slip(ms)
      setSlipDrag(null)
      return
    }
    if (scrub === null) return
    if (playing) onSeek(scrub)
    setScrub(null)
  }

  function onKeyDown(e: React.KeyboardEvent): void {
    if (e.ctrlKey || e.metaKey || e.altKey) return
    const beats = e.shiftKey ? beatsPerBar(grid.timeSignature) : 1
    let t: number
    if (e.key === 'ArrowRight') t = stepOnGrid(grid, position, 1, beats)
    else if (e.key === 'ArrowLeft') t = stepOnGrid(grid, position, -1, beats)
    else if (e.key === 'Home') t = 0
    else if (e.key === 'End') t = duration
    else return
    e.preventDefault()
    e.stopPropagation()
    onSeek(Math.max(0, Math.min(duration, t)))
  }

  /** The audio (lanes + playhead) slides while a track drag is in progress; the grid doesn't */
  const slidePx = slipDrag?.px ?? 0
  const slideMs = view ? (slidePx / view.pxPerSec) * 1000 : 0
  const headX = view ? (head - view.start) * view.pxPerSec + slidePx : -1
  const headVisible = headX >= -1 && headX <= width + 1
  const where = barBeatAt(grid, head)
  const ready = lanes.every((l) => l.peaks) && !!view

  return (
    <Grid
      templateColumns={`${HEADER_W} minmax(0, 1fr)`}
      bg="daw.canvas"
      borderWidth="1px"
      borderColor="daw.border"
      rounded="inset"
      overflow="hidden"
    >
      {/* ── Left: ruler corner (zoom) + lane headers ── */}
      <Stack gap="0" bg="daw.panel" borderEndWidth="1px" borderColor="daw.border">
        <HStack
          h={`${RULER_H}px`}
          px="1.5"
          gap="1"
          justify="space-between"
          borderBottomWidth="1px"
          borderColor="daw.border"
        >
          <Text fontSize="2xs" color="daw.fgMuted" fontWeight="semibold" ps="1">
            ซูม
          </Text>
          <HStack gap="1">
            <IconButton
              {...dawButton}
              size="2xs"
              aria-label="ซูมออก (−)"
              title="ซูมออก (−)"
              disabled={!ready}
              onClick={() => zoomAt(1 / ZOOM_STEP)}
            >
              <ZoomOut />
            </IconButton>
            <IconButton
              {...dawButton}
              size="2xs"
              aria-label="ซูมเข้า (+)"
              title="ซูมเข้า (+) · Ctrl+ล้อเมาส์ซูมตรงตำแหน่งเมาส์"
              disabled={!ready}
              onClick={() => zoomAt(ZOOM_STEP)}
            >
              <ZoomIn />
            </IconButton>
          </HStack>
        </HStack>
        {lanes.map(({ name }) => (
          <LaneHeader key={name} name={name} mix={mix[name]} onMix={onMix} />
        ))}
        <Box h="3" borderTopWidth="1px" borderColor="daw.border" />
      </Stack>

      {/* ── Right: ruler + waveforms + grid overlay + playhead ── */}
      <Stack gap="0" minW="0">
        <Box
          ref={areaRef}
          position="relative"
          h={`${RULER_H + LANE_H * lanes.length}px`}
          cursor={ready ? 'text' : 'default'}
          touchAction="none"
          outline="none"
          role="slider"
          tabIndex={0}
          aria-label={
            moveTrack
              ? 'หัวเล่น (ลูกศรซ้าย/ขวาเลื่อนทีละจังหวะ, Shift ทีละบาร์) · ลากคลื่นเสียงเพื่อขยับแทร็ก'
              : 'หัวเล่น (ลูกศรซ้าย/ขวาเลื่อนทีละจังหวะ, Shift ทีละบาร์)'
          }
          aria-valuemin={0}
          aria-valuemax={Math.round(duration * 1000) / 1000}
          aria-valuenow={Math.round(head * 1000) / 1000}
          aria-valuetext={`บาร์ ${where.bar} จังหวะ ${where.beat}, ${formatPrecise(head)}`}
          _focusVisible={{ boxShadow: 'inset 0 0 0 2px {colors.daw.neon}' }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onKeyDown={onKeyDown}
        >
          {lanes.map(({ name, peaks }, i) => (
            <Box
              key={name}
              position="absolute"
              left="0"
              right="0"
              top={`${RULER_H + LANE_H * i}px`}
              h={`${LANE_H}px`}
              borderTopWidth={i ? '1px' : '0'}
              borderColor="daw.border"
              overflow="hidden"
              opacity={mix[name].muted ? 0.35 : 1}
              cursor={moveTrack && ready ? (slipDrag ? 'grabbing' : 'grab') : undefined}
            >
              {peaks ? (
                <canvas
                  ref={(el) => {
                    laneRefs.current[i] = el
                  }}
                  style={{
                    width: '100%',
                    height: '100%',
                    display: 'block',
                    transform: slidePx ? `translateX(${slidePx}px)` : undefined
                  }}
                  aria-hidden
                />
              ) : (
                <Flex h="full" align="center" justify="center">
                  <Text fontSize="sm" color="daw.fgMuted">
                    {loadingLabel}
                  </Text>
                </Flex>
              )}
            </Box>
          ))}

          <canvas
            ref={overlayRef}
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              pointerEvents: 'none'
            }}
            aria-hidden
          />

          {slipDrag && (
            <Box
              position="absolute"
              top={`${RULER_H + 6}px`}
              left="2"
              px="2"
              py="0.5"
              rounded="sm"
              bg="daw.neon"
              color="daw.canvas"
              fontFamily="mono"
              fontSize="xs"
              fontWeight="bold"
              fontVariantNumeric="tabular-nums"
              pointerEvents="none"
              aria-hidden
            >
              แทร็ก {slideMs >= 0 ? '+' : '−'}
              {Math.abs(slideMs).toFixed(1)} ms
            </Box>
          )}

          {view && headVisible && (
            <Box
              position="absolute"
              top="0"
              bottom="0"
              left="0"
              w="0"
              pointerEvents="none"
              style={{ transform: `translateX(${headX}px)` }}
              aria-hidden
            >
              <Box position="absolute" top="0" bottom="0" left="-1px" w="2px" bg="daw.neon" />
              <Box
                position="absolute"
                top="0"
                left="-7px"
                w="14px"
                h="12px"
                bg="daw.neon"
                css={{ clipPath: 'polygon(0 0, 100% 0, 100% 45%, 50% 100%, 0 45%)' }}
              />
            </Box>
          )}
        </Box>

        {/* Scrollbar over the whole song */}
        <Box
          ref={scrollerRef}
          h="3"
          overflowX="auto"
          overflowY="hidden"
          borderTopWidth="1px"
          borderColor="daw.border"
          onScroll={onScrollbar}
          aria-hidden
          css={{
            scrollbarWidth: 'thin',
            scrollbarColor: '{colors.daw.borderStrong} transparent',
            '&::-webkit-scrollbar': { height: '10px' },
            '&::-webkit-scrollbar-thumb': {
              background: '{colors.daw.borderStrong}',
              borderRadius: '999px'
            }
          }}
        >
          <Box h="1px" w={view ? `${duration * view.pxPerSec}px` : '100%'} />
        </Box>
      </Stack>
    </Grid>
  )
}

/** Lane name, color and its mute / solo switches. */
const LaneHeader = memo(function LaneHeader({
  name,
  mix,
  onMix
}: {
  name: StemName
  mix: StemMix
  /** Stable (the player's setMix), so the header skips playhead re-renders */
  onMix: (name: StemName, patch: Partial<StemMix>) => void
}): React.JSX.Element {
  const label = STEM_LABEL[name]
  const english = name === 'drums' ? 'Drums' : name === 'bass' ? 'Bass' : name
  return (
    <Stack
      h={`${LANE_H}px`}
      px="3"
      py="2.5"
      gap="2"
      justify="space-between"
      borderBottomWidth="1px"
      borderColor="daw.border"
      _last={{ borderBottomWidth: 0 }}
    >
      <HStack gap="2" minW="0">
        <Box boxSize="2.5" rounded="full" flexShrink={0} bg={LANE_COLOR[name]} />
        <Stack gap="0" minW="0">
          <Text fontSize="sm" fontWeight="semibold" color="daw.fg" truncate>
            {label}
          </Text>
          <Text fontSize="2xs" color="daw.fgMuted" textTransform="capitalize">
            {english}
          </Text>
        </Stack>
      </HStack>
      <HStack gap="1">
        <Button
          {...dawButton}
          size="2xs"
          flex="1"
          aria-pressed={mix.muted}
          aria-label={`ปิดเสียง${label}`}
          title={`ปิดเสียง${label}`}
          onClick={() => onMix(name, { muted: !mix.muted })}
        >
          M
        </Button>
        <Button
          {...dawButton}
          size="2xs"
          flex="1"
          aria-pressed={mix.solo}
          aria-label={`ฟังเฉพาะ${label}`}
          title={`ฟังเฉพาะ${label} (ช่วยฟังจังหวะตอนจัดตาราง)`}
          onClick={() => onMix(name, { solo: !mix.solo })}
        >
          S
        </Button>
      </HStack>
    </Stack>
  )
})

/**
 * Draws the ruler (bar numbers), the beat grid over the lanes, the loop region and the
 * end-of-song shade. Bars are labelled every 1, 2, 4… bars so labels never collide; beats
 * appear once they're ≥ 6 px apart and get "bar.beat" labels once there's room.
 */
function drawGrid(
  g: CanvasRenderingContext2D,
  {
    grid,
    view,
    dpr,
    duration,
    loop,
    area
  }: {
    grid: BeatGrid
    view: View
    dpr: number
    duration: number
    loop: LoopRegion | null
    area: Element
  }
): void {
  const { width: W, height: H } = g.canvas
  const R = RULER_H * dpr
  const c = (token: string): string => tokenValue(area, token)
  const mono = getComputedStyle(area).getPropertyValue('--chakra-fonts-mono') || 'monospace'
  const x = (t: number): number => (t - view.start) * view.pxPerSec * dpr
  const line = (px: number, w: number, y0: number, y1: number): void =>
    g.fillRect(Math.round(px - w / 2), y0, Math.max(1, Math.round(w)), y1 - y0)

  g.clearRect(0, 0, W, H)
  g.fillStyle = c('daw.panel')
  g.fillRect(0, 0, W, R)
  g.fillStyle = c('daw.border')
  g.fillRect(0, R - dpr, W, dpr)

  // Before the start of the song (the view can slide there to move the track)
  const startX = x(0)
  if (startX > 0) {
    g.fillStyle = 'rgba(0,0,0,0.5)'
    g.fillRect(0, R, Math.min(W, startX), H - R)
  }

  // Past the end of the song
  const endX = x(duration)
  if (endX < W) {
    g.fillStyle = 'rgba(0,0,0,0.5)'
    g.fillRect(Math.max(0, endX), R, W - endX, H - R)
  }

  if (loop) {
    g.fillStyle = c('daw.neonSubtle')
    g.fillRect(x(loop.a), R, x(loop.b) - x(loop.a), H - R)
  }

  const beat = beatSeconds(grid)
  const origin = grid.offsetMs / 1000
  const bpb = beatsPerBar(grid.timeSignature)
  const pxBeat = beat * view.pxPerSec
  const pxBar = pxBeat * bpb
  const showBeats = pxBeat >= 6
  const beatLabels = pxBeat >= 52
  let every = 1
  while (pxBar * every < 44) every *= 2

  const first = Math.floor((view.start - origin) / beat) - 1
  const last = Math.ceil((view.start + W / dpr / view.pxPerSec - origin) / beat) + 1
  const neon = c('daw.neon')
  const beatLine = c('daw.beatLine')
  const fg = c('daw.fg')
  const subtle = c('daw.fgSubtle')
  g.textBaseline = 'middle'

  for (let n = first; n <= last; n++) {
    const t = origin + n * beat
    if (t < -1e-9 || t > duration) continue
    const px = x(t)
    const barIndex = Math.floor(n / bpb)
    const inBar = mod(n, bpb)
    if (inBar === 0) {
      const labelled = mod(barIndex, every) === 0
      if (!labelled && pxBar < 8) continue
      const isOne = barIndex === 0
      g.fillStyle = neon
      g.globalAlpha = isOne ? 1 : labelled ? 0.8 : 0.5
      line(px, (isOne ? 2 : 1) * dpr, R * 0.2, H)
      g.globalAlpha = 1
      if (labelled) {
        g.fillStyle = barIndex >= 0 ? fg : subtle
        g.font = `${isOne ? 'bold ' : ''}${11 * dpr}px ${mono}`
        g.fillText(String(barIndex + 1), px + 4 * dpr, R * 0.45)
      }
    } else if (showBeats) {
      g.fillStyle = beatLine
      line(px, dpr, R, H)
      g.fillStyle = subtle
      line(px, dpr, R * 0.65, R)
      if (beatLabels) {
        g.font = `${10 * dpr}px ${mono}`
        g.fillText(`${barIndex + 1}.${inBar + 1}`, px + 3 * dpr, R * 0.45)
      }
    }
  }

  // Anchor flag under bar 1 beat 1
  const a = x(origin)
  if (origin >= 0 && a > -8 * dpr && a < W + 8 * dpr) {
    g.fillStyle = neon
    g.beginPath()
    g.moveTo(a - 5 * dpr, R)
    g.lineTo(a + 5 * dpr, R)
    g.lineTo(a, R + 6 * dpr)
    g.closePath()
    g.fill()
  }
}
