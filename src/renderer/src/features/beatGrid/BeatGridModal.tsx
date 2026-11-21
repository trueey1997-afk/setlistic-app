import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Badge,
  Box,
  Button,
  CloseButton,
  Dialog,
  Flex,
  HStack,
  IconButton,
  Kbd,
  NativeSelect,
  Portal,
  Stack,
  Text,
  VisuallyHidden
} from '@chakra-ui/react'
import { Magnet, Metronome, Pause, Pin, Play, Repeat, Save } from 'lucide-react'
import {
  STEM_NAMES,
  TIME_SIGNATURES,
  type BeatGrid,
  type StemName,
  type TimeSignature
} from '@shared/types'
import { barBeatAt, MIN_OFFSET_MS, sameGrid } from '@shared/beatGrid'
import type { StemPlayer } from '@renderer/audio/stemPlayerTypes'
import { buildPeaks, findOnset } from '@renderer/audio/waveform'
import { GridTimeline, type GridTimelineHandle } from './GridTimeline'
import {
  ControlGroup,
  DawLabel,
  MoveTargetSwitch,
  NudgeGroup,
  TempoControl,
  type MoveTarget
} from './controls'
import { dawButton, dawPrimary } from './styles'
import { useTapTempo } from './useTapTempo'
import { formatPrecise } from './format'

/** Stems shown as lanes: the ones that carry the pulse. */
const LANES: StemName[] = ['drums', 'bass']

export interface BeatGridModalProps {
  open: boolean
  onClose: () => void
  player: StemPlayer
  /** The grid as stored; the editor starts from it and Cancel goes back to it */
  savedGrid: BeatGrid
  /** Resolves true once stored */
  onSave: (grid: BeatGrid) => Promise<boolean>
  loopOn: boolean
  onToggleLoop: () => void
}

/**
 * "Sync Grid": line the metronome's beat grid up with the stems. Tempo, offset and signature
 * edits drive the metronome live (play and listen while adjusting); Save stores them,
 * closing without saving puts the stored grid back.
 */
export function BeatGridModal({ open, onClose, ...props }: BeatGridModalProps): React.JSX.Element {
  /** Set by the editor: false when the person chooses to keep unsaved changes */
  const canClose = useRef<() => boolean>(() => true)

  return (
    <Dialog.Root
      open={open}
      placement="center"
      lazyMount
      unmountOnExit
      closeOnInteractOutside={false}
      onOpenChange={(e) => {
        if (!e.open && canClose.current()) onClose()
      }}
    >
      <Portal>
        <Dialog.Backdrop bg="blackAlpha.700" />
        <Dialog.Positioner>
          <Dialog.Content
            className="dark"
            w="calc(100% - {spacing.8})"
            maxW="dialog.xl"
            bg="daw.bg"
            color="daw.fg"
            borderWidth="1px"
            borderColor="daw.border"
            rounded="card"
            overflow="hidden"
            boxShadow="0 24px 64px rgba(0,0,0,0.6)"
          >
            <BeatGridEditor
              {...props}
              onClose={onClose}
              registerCloseGuard={(guard) => (canClose.current = guard)}
            />
          </Dialog.Content>
        </Dialog.Positioner>
      </Portal>
    </Dialog.Root>
  )
}

function BeatGridEditor({
  player,
  savedGrid,
  onSave,
  onClose,
  loopOn,
  onToggleLoop,
  registerCloseGuard
}: Omit<BeatGridModalProps, 'open'> & {
  registerCloseGuard: (guard: () => boolean) => void
}): React.JSX.Element {
  const [draft, setDraft] = useState(savedGrid)
  const [snap, setSnap] = useState(true)
  const [moveTarget, setMoveTarget] = useState<MoveTarget>('track')
  const [announcement, setAnnouncement] = useState('')
  const timeline = useRef<GridTimelineHandle>(null)
  const dirty = !sameGrid(draft, savedGrid)
  const ready = player.status === 'ready'
  const { setGrid, load, getBuffer, status } = player

  const update = useCallback(
    (patch: Partial<BeatGrid>) => setDraft((d) => ({ ...d, ...patch })),
    []
  )
  const setBpm = useCallback((bpm: number) => update({ bpm }), [update])
  const [tap, tapCount] = useTapTempo(setBpm)

  // Edits are heard right away; the host puts the saved grid back when this closes
  useEffect(() => setGrid(draft), [draft, setGrid])

  // Waveforms need the decoded audio
  useEffect(() => {
    if (status === 'idle') void load()
  }, [status, load])

  useEffect(() => {
    registerCloseGuard(() => !dirty || confirm('ยังไม่ได้บันทึกตารางจังหวะ ปิดโดยไม่บันทึก?'))
  }, [dirty, registerCloseGuard])

  const lanes = useMemo(
    () =>
      LANES.map((name) => {
        const buffer = status === 'ready' ? getBuffer(name) : null
        return { name, peaks: buffer ? buildPeaks(buffer) : null }
      }),
    [status, getBuffer]
  )

  const where = barBeatAt(draft, player.position)

  function togglePlay(): void {
    if (player.playing) player.pause()
    else void player.play()
  }

  /** Bar 1 beat 1 = the playhead, or the strongest hit near it when snapping is on. */
  function setDownbeat(): void {
    let at = player.position
    if (snap) {
      for (const lane of lanes) {
        const hit = lane.peaks ? findOnset(lane.peaks, at) : at
        if (hit !== at) {
          at = hit
          break
        }
      }
    }
    update({ offsetMs: Math.round(at * 10_000) / 10 })
    if (!player.playing) player.seek(at)
    setAnnouncement(`ปักหมุดบาร์ 1 จังหวะ 1 ที่ ${formatPrecise(at)}`)
  }

  // Stable callbacks, so memoised controls skip the 60 fps playhead re-renders
  const { duration } = player
  const shiftGrid = useCallback(
    (deltaMs: number) =>
      setDraft((d) => ({
        ...d,
        offsetMs:
          Math.round(
            Math.min(duration * 1000, Math.max(MIN_OFFSET_MS, d.offsetMs + deltaMs)) * 10
          ) / 10
      })),
    [duration]
  )

  /** The track moved later = bar 1 now falls earlier in the audio */
  const slipTrack = useCallback((deltaMs: number) => shiftGrid(-deltaMs), [shiftGrid])

  /** ±ms buttons and [ ]: move whichever the switch says */
  const nudge = useCallback(
    (deltaMs: number) => {
      if (moveTarget === 'track' && timeline.current) timeline.current.slip(deltaMs)
      else shiftGrid(deltaMs)
    },
    [moveTarget, shiftGrid]
  )

  /**
   * Closes at once: the host applies the grid immediately and writes the file behind it
   * (putting the old grid back, with an error toast, if that fails).
   */
  function save(): void {
    registerCloseGuard(() => true) // Saved: closing must not ask about unsaved changes
    void onSave(draft)
    onClose()
  }

  function close(): void {
    if (!dirty || confirm('ยังไม่ได้บันทึกตารางจังหวะ ปิดโดยไม่บันทึก?')) onClose()
  }

  /** Keys are matched by `code` so they work on a Thai keyboard layout too. */
  function onKeyDown(e: React.KeyboardEvent): void {
    const target = e.target as HTMLElement
    if (target.closest('input, select, textarea')) return
    if (e.ctrlKey || e.metaKey || e.altKey) return
    switch (e.code) {
      case 'Space':
        if (!e.repeat) togglePlay()
        break
      case 'KeyT':
        tap()
        break
      case 'KeyD':
        setDownbeat()
        break
      case 'KeyM':
        player.setMetronomeOn(!player.metronomeOn)
        break
      case 'KeyL':
        if (ready) onToggleLoop()
        break
      case 'KeyG':
        setMoveTarget(moveTarget === 'track' ? 'grid' : 'track')
        break
      case 'BracketLeft':
        nudge(e.shiftKey ? -10 : -1)
        break
      case 'BracketRight':
        nudge(e.shiftKey ? 10 : 1)
        break
      case 'Equal':
      case 'NumpadAdd':
        timeline.current?.zoomIn()
        break
      case 'Minus':
      case 'NumpadSubtract':
        timeline.current?.zoomOut()
        break
      default:
        return
    }
    e.preventDefault()
    e.stopPropagation()
  }

  const loadingLabel =
    status === 'error'
      ? (player.error ?? 'โหลดเสียงไม่ได้')
      : `กำลังโหลดเสียง ${player.loadedCount}/${STEM_NAMES.length}…`

  return (
    <Stack gap="0" onKeyDown={onKeyDown}>
      <VisuallyHidden aria-live="polite">{announcement}</VisuallyHidden>

      {/* ── Header ── */}
      <HStack px="5" h="14" gap="3" borderBottomWidth="1px" borderColor="daw.border" bg="daw.panel">
        <Box color="daw.neon" flexShrink={0} aria-hidden>
          <Metronome size={20} />
        </Box>
        <Stack gap="0" minW="0" flex="1">
          <Dialog.Title fontSize="md" fontWeight="semibold" lineHeight="1.3" truncate>
            ตั้งค่าเมโทรนอมและจัดตารางจังหวะ
          </Dialog.Title>
          <Dialog.Description fontSize="xs" color="daw.fgMuted">
            Beat Grid Alignment · ฟังไปพร้อมกับปรับได้ทันที
          </Dialog.Description>
        </Stack>
        {dirty && (
          <Badge
            size="sm"
            variant="outline"
            color="daw.neon"
            borderColor="daw.neon"
            boxShadow="none"
            borderWidth="1px"
          >
            ยังไม่บันทึก
          </Badge>
        )}
        <CloseButton
          size="sm"
          color="daw.fgMuted"
          _hover={{ bg: 'daw.hover', color: 'daw.fg' }}
          _focusVisible={{ outline: '2px solid', outlineColor: 'daw.neon' }}
          aria-label="ปิด"
          onClick={close}
        />
      </HStack>

      {/* ── Top control bar ── */}
      <Flex
        px="5"
        py="3"
        gap="3"
        wrap="wrap"
        align="center"
        bg="daw.panel"
        borderBottomWidth="1px"
        borderColor="daw.border"
      >
        <ControlGroup aria-label="Transport">
          <IconButton
            {...dawPrimary}
            size="sm"
            rounded="full"
            aria-label={player.playing ? 'หยุด (Space)' : 'เล่น (Space)'}
            title={player.playing ? 'หยุด (Space)' : 'เล่น (Space)'}
            loading={status === 'loading'}
            onClick={togglePlay}
          >
            {player.playing ? <Pause /> : <Play />}
          </IconButton>
          <IconButton
            {...dawButton}
            size="sm"
            aria-pressed={loopOn}
            aria-label="เล่นวนช่วง A–B (L)"
            title="เล่นวนช่วง A–B (L) · ตั้งหมุด A/B บนคลื่นเสียงในแผง Stems"
            disabled={!ready}
            onClick={onToggleLoop}
          >
            <Repeat />
          </IconButton>
          <Stack gap="0.5" px="2" minW="24" aria-hidden>
            <Text
              fontFamily="mono"
              fontSize="md"
              fontWeight="bold"
              lineHeight="1"
              color="daw.neon"
              fontVariantNumeric="tabular-nums"
            >
              {where.bar}.{where.beat}
            </Text>
            <Text
              fontFamily="mono"
              fontSize="2xs"
              lineHeight="1"
              color="daw.fgMuted"
              fontVariantNumeric="tabular-nums"
            >
              {formatPrecise(player.position)}
            </Text>
          </Stack>
        </ControlGroup>

        <TempoControl bpm={draft.bpm} onChange={setBpm} onTap={tap} tapCount={tapCount} />

        <ControlGroup label="จังหวะ">
          <NativeSelect.Root size="xs" w="20">
            <NativeSelect.Field
              aria-label="Time signature"
              fontFamily="mono"
              fontWeight="semibold"
              bg="daw.canvas"
              color="daw.fg"
              borderColor="daw.borderStrong"
              _focusVisible={{ outline: '2px solid', outlineColor: 'daw.neon' }}
              value={draft.timeSignature}
              onChange={(e) => update({ timeSignature: e.target.value as TimeSignature })}
            >
              {TIME_SIGNATURES.map((ts) => (
                <option key={ts} value={ts}>
                  {ts}
                </option>
              ))}
            </NativeSelect.Field>
            <NativeSelect.Indicator color="daw.fgMuted" />
          </NativeSelect.Root>
          <Button
            {...dawButton}
            size="xs"
            aria-pressed={draft.countIn}
            title="กด ▶ แล้วนับเข้า 1 บาร์ก่อนเพลงเริ่ม"
            onClick={() => update({ countIn: !draft.countIn })}
          >
            Count-in 1 Bar
          </Button>
        </ControlGroup>

        <Button
          {...dawButton}
          h="11"
          ms={{ base: '0', xl: 'auto' }}
          aria-pressed={player.metronomeOn}
          title="เปิด/ปิดเสียงเมโทรนอม (M)"
          onClick={() => player.setMetronomeOn(!player.metronomeOn)}
        >
          <Metronome /> เมโทรนอม {player.metronomeOn ? 'เปิด' : 'ปิด'}
        </Button>
      </Flex>

      {/* ── Waveforms + beat grid ── */}
      <Box px="5" py="4" bg="daw.bg">
        <GridTimeline
          ref={timeline}
          grid={draft}
          position={player.position}
          duration={player.duration}
          playing={player.playing}
          lanes={lanes}
          mix={player.mix}
          onMix={player.setMix}
          loop={loopOn ? player.loop : null}
          loadingLabel={loadingLabel}
          onSeek={player.seek}
          moveTrack={moveTarget === 'track'}
          onSlip={slipTrack}
        />
        <Shortcuts />
      </Box>

      {/* ── Alignment + actions ── */}
      <Flex
        px="5"
        py="3"
        gap="3"
        wrap="wrap"
        align="center"
        bg="daw.panel"
        borderTopWidth="1px"
        borderColor="daw.border"
      >
        <ControlGroup aria-label="ตั้งจุดเริ่มบาร์ 1">
          <Button
            {...dawPrimary}
            size="xs"
            disabled={!ready}
            title="ตั้งบาร์ 1 จังหวะ 1 ที่หัวเล่น (D) · หยุดเพลงที่เสียงกระเดื่องแรกก่อนแล้วกด"
            onClick={setDownbeat}
          >
            <Pin /> ปักหมุด 1.1 (Set Downbeat)
          </Button>
          <IconButton
            {...dawButton}
            size="xs"
            aria-pressed={snap}
            aria-label="ดูดเข้าหาเสียงกลอง/เบสที่ใกล้ที่สุด (ภายใน 30 ms)"
            title="ดูดเข้าหาเสียงกลอง/เบสที่ใกล้ที่สุด (ภายใน 30 ms)"
            onClick={() => setSnap(!snap)}
          >
            <Magnet />
          </IconButton>
        </ControlGroup>

        <MoveTargetSwitch value={moveTarget} onChange={setMoveTarget} />
        <NudgeGroup target={moveTarget} offsetMs={draft.offsetMs} onNudge={nudge} />

        <HStack gap="2" ms="auto">
          <Button {...dawButton} variant="ghost" bg="transparent" onClick={close}>
            ยกเลิก
          </Button>
          <Button {...dawPrimary} disabled={!dirty} onClick={save}>
            <Save /> บันทึก (Save)
          </Button>
        </HStack>
      </Flex>
    </Stack>
  )
}

const SHORTCUTS: [string, string][] = [
  ['Space', 'เล่น/หยุด'],
  ['T', 'แทป BPM'],
  ['D', 'ปักหมุด 1.1'],
  ['ลาก', 'ขยับแทร็ก (Shift = ละเอียด)'],
  ['[ ]', 'ขยับ 1 ms (Shift 10 ms)'],
  ['G', 'สลับขยับแทร็ก/ตาราง'],
  ['← →', 'หัวเล่นทีละจังหวะ'],
  ['+ −', 'ซูม'],
  ['M', 'เมโทรนอม']
]

const Shortcuts = memo(function Shortcuts(): React.JSX.Element {
  return (
    <Flex mt="2.5" gap="4" rowGap="1" wrap="wrap" aria-label="คีย์ลัด">
      {SHORTCUTS.map(([key, label]) => (
        <HStack key={key} gap="1.5">
          <Kbd
            size="sm"
            bg="daw.raised"
            color="daw.fg"
            borderColor="daw.borderStrong"
            fontFamily="mono"
          >
            {key}
          </Kbd>
          <DawLabel>{label}</DawLabel>
        </HStack>
      ))}
    </Flex>
  )
})
