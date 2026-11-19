import { useEffect, useMemo, useState } from 'react'
import {
  Badge,
  Box,
  Button,
  Flex,
  Grid,
  HStack,
  IconButton,
  Slider,
  Stack,
  Text,
  VisuallyHidden
} from '@chakra-ui/react'
import {
  Grid3x3,
  Metronome,
  Minus,
  Pause,
  Play,
  Plus,
  Repeat,
  SkipBack,
  Volume,
  Volume1,
  Volume2,
  VolumeX
} from 'lucide-react'
import {
  STEM_LABEL,
  STEM_NAMES,
  type BeatGrid,
  type MusicalKey,
  type StemName
} from '@shared/types'
import { formatClock } from '@shared/format'
import { transposeKey } from '@shared/music'
import { defaultGrid } from '@shared/beatGrid'
import {
  useStemPlayer,
  DEFAULT_MASTER_VOLUME,
  PEAK_COUNT,
  type LoopRegion
} from '@renderer/hooks/useStemPlayer'
import { BeatGridModal } from './beatGrid/BeatGridModal'

/** What the mixer needs to know about the song. */
export interface SongStemsData {
  title: string
  artist?: string
  /** `stems://` URLs from StemsState */
  stems: { name: StemName; url: string }[]
  /** Seconds. Shown until the audio loads and reports its real length. */
  duration?: number | null
  /** The song's written key; the key control shows where a pitch shift lands. */
  initialKey?: MusicalKey | null
  /** The song's BPM: the metronome's tempo until a beat grid is saved */
  bpm?: number | null
  /** Beat grid saved for these stems */
  grid?: BeatGrid | null
}

/** Theme palette per stem (see theme/system.ts). */
const STEM_COLOR: Record<StemName, string> = {
  vocals: 'stemVocals',
  drums: 'stemDrums',
  bass: 'stemBass',
  guitar: 'stemGuitar',
  piano: 'stemPiano',
  other: 'stemOther'
}

const STEM_CODE: Record<StemName, string> = {
  vocals: 'VX',
  drums: 'DR',
  bass: 'BS',
  guitar: 'GT',
  piano: 'KY',
  other: 'OT'
}

/* ───────────── Fader law: evenly spaced dB marks, top to bottom ───────────── */

const DB_MARKS = [6, 0, -6, -12, -24, -48, -Infinity]
const SEGMENT = 100 / (DB_MARKS.length - 1)
const GAIN_AT_FLOOR = 10 ** (-48 / 20)
const dbToGain = (db: number): number => 10 ** (db / 20)

/** Fader position (0–100) → linear gain. Between marks dB moves linearly; below −48 it fades to 0. */
function faderToGain(position: number): number {
  const fromTop = (100 - position) / SEGMENT
  const i = Math.min(DB_MARKS.length - 2, Math.floor(fromTop))
  const f = fromTop - i
  if (i === DB_MARKS.length - 2) return GAIN_AT_FLOOR * (1 - f)
  return dbToGain(DB_MARKS[i] + (DB_MARKS[i + 1] - DB_MARKS[i]) * f)
}

function gainToFader(gain: number): number {
  if (gain <= 0) return 0
  const db = 20 * Math.log10(gain)
  if (db >= DB_MARKS[0]) return 100
  if (db < -48) return (1 - (DB_MARKS.length - 2 + (1 - gain / GAIN_AT_FLOOR)) / 6) * 100
  const i = DB_MARKS.findIndex((m, k) => db <= m && db >= DB_MARKS[k + 1])
  const f = (DB_MARKS[i] - db) / (DB_MARKS[i] - DB_MARKS[i + 1])
  return 100 - (i + f) * SEGMENT
}

const MINUS = '−'

function formatDb(gain: number): string {
  if (gain < 1e-5) return `${MINUS}∞ dB`
  const db = 20 * Math.log10(gain)
  if (Math.abs(db) < 0.05) return '0.0 dB'
  return `${db > 0 ? '+' : MINUS}${Math.abs(db).toFixed(1)} dB`
}

const formatMark = (db: number): string =>
  db === -Infinity ? `${MINUS}∞` : db > 0 ? `+${db}` : db < 0 ? `${MINUS}${-db}` : '0'

const formatSemitones = (n: number): string => (n < 0 ? `${MINUS}${-n}` : `+${n}`)

/** Mixer cards per row: 2 when very narrow, 3 in the inspector, 6 when there's room. */
const GRID_COLUMNS = {
  '@container (min-width: 20rem)': { gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' },
  '@container (min-width: 36rem)': { gridTemplateColumns: 'repeat(6, minmax(0, 1fr))' }
}

const PITCH_RANGE = 12
/** New A–B loops start at the playhead and run this long. */
const DEFAULT_LOOP_LENGTH = 30
const MIN_LOOP_LENGTH = 1

/**
 * Stem player for the song page: transport (restart, play, time), A–B loop, key control,
 * a waveform you click to seek, and one fader card per stem with mute / solo.
 * Colors come from the theme's semantic tokens, so it follows light / dark / stage and the
 * chosen accent. Remount (change `key`) when the stem files change.
 *
 * Two layouts: full (a row of vertical fader cards, for Main) and `compact` (one horizontal
 * strip per stem and a two-row transport, for the ~320px inspector).
 */
export function SongStemsMixer({
  songData,
  compact,
  onPitchChange,
  onSaveGrid
}: {
  songData: SongStemsData
  /** Narrow column: horizontal strips, no song title (the page header already shows it). */
  compact?: boolean
  /** Called with the new shift in semitones (−12…+12) */
  onPitchChange?: (semitones: number) => void
  /** Stores an edited beat grid; resolves true once saved. Without it there's no Sync Grid. */
  onSaveGrid?: (grid: BeatGrid) => Promise<boolean>
}): React.JSX.Element {
  const player = useStemPlayer(songData.stems)
  const [pitch, setPitch] = useState(0)
  const [region, setRegion] = useState<LoopRegion | null>(null)
  const [loopOn, setLoopOn] = useState(false)
  const [gridOpen, setGridOpen] = useState(false)
  const savedGrid = useMemo(
    () => songData.grid ?? defaultGrid(songData.bpm),
    [songData.grid, songData.bpm]
  )
  const { setGrid, setMetronomeOn, metronomeOn } = player

  // The metronome follows the saved grid, except while the editor plays its draft
  useEffect(() => {
    if (!gridOpen) setGrid(savedGrid)
  }, [gridOpen, savedGrid, setGrid])

  const ready = player.status === 'ready'
  const loading = player.status === 'loading'
  const duration = player.duration || songData.duration || 0
  const anySolo = STEM_NAMES.some((n) => player.mix[n].solo)
  const { setLoop } = player

  useEffect(() => {
    setLoop(loopOn && region ? region : null)
  }, [loopOn, region, setLoop])

  function changePitch(next: number): void {
    const clamped = Math.max(-PITCH_RANGE, Math.min(PITCH_RANGE, next))
    setPitch(clamped)
    onPitchChange?.(clamped)
  }

  function toggleLoop(): void {
    if (!loopOn && !region) {
      const a = player.position >= duration - MIN_LOOP_LENGTH ? 0 : player.position
      setRegion({ a, b: Math.min(duration, a + DEFAULT_LOOP_LENGTH) })
    }
    setLoopOn(!loopOn)
  }

  const toggleMetronome = (): void => setMetronomeOn(!metronomeOn)
  const metronomeTitle =
    `เมโทรนอม ${metronomeOn ? 'เปิด' : 'ปิด'} · ${savedGrid.bpm.toFixed(2)} BPM ${savedGrid.timeSignature}` +
    (songData.grid ? '' : ' (ยังไม่ได้จัดตาราง กด Sync Grid)')

  const status = loading
    ? `กำลังโหลด ${player.loadedCount}/${songData.stems.length}`
    : player.playing
      ? 'กำลังเล่น'
      : 'หยุดอยู่'

  const playControls = (
    <HStack gap="3">
      <IconButton
        variant="outline"
        aria-label="กลับไปต้นเพลง (0:00)"
        title="กลับไปต้นเพลง (0:00)"
        onClick={() => player.seek(region && loopOn ? region.a : 0)}
      >
        <SkipBack />
      </IconButton>
      <IconButton
        size="xl"
        rounded="full"
        colorPalette="accent"
        aria-label={player.playing ? 'หยุด' : 'เล่น'}
        loading={loading}
        onClick={player.playing ? player.pause : player.play}
      >
        {player.playing ? <Pause /> : <Play />}
      </IconButton>
      <HStack
        gap="1.5"
        px="3"
        h="control.h"
        rounded="chip"
        bg="bg.subtle"
        borderWidth="1px"
        fontFamily="mono"
        fontVariantNumeric="tabular-nums"
        whiteSpace="nowrap"
      >
        <Text fontSize="md" fontWeight="bold" color="accent.fg">
          {formatClock(Math.floor(player.position))}
        </Text>
        <Text fontSize="xs" color="fg.muted">
          / {duration ? formatClock(Math.round(duration)) : '–:––'}
        </Text>
      </HStack>
    </HStack>
  )

  const loopButton = (
    <Button
      variant={loopOn ? 'subtle' : 'outline'}
      colorPalette={loopOn ? 'accent' : 'gray'}
      aria-pressed={loopOn}
      aria-label="เล่นวนช่วง A–B"
      disabled={!ready}
      title={ready ? 'เล่นวนช่วง A–B (ลากหมุด A / B บนคลื่นเสียง)' : 'กด ▶ เพื่อโหลดเสียงก่อน'}
      onClick={toggleLoop}
    >
      <Repeat /> A–B Loop
    </Button>
  )

  const metronomeButton = (
    <Button
      variant={metronomeOn ? 'solid' : 'outline'}
      colorPalette={metronomeOn ? 'metro' : 'gray'}
      aria-pressed={metronomeOn}
      title={metronomeTitle}
      onClick={toggleMetronome}
    >
      <Metronome /> Metronome
    </Button>
  )

  const gridButton = onSaveGrid && (
    <Button
      variant="outline"
      title="จัดตารางจังหวะให้ตรงกับเพลง (BPM, จุดเริ่มบาร์ 1, นับเข้า)"
      onClick={() => setGridOpen(true)}
    >
      <Grid3x3 /> Sync Grid
    </Button>
  )

  return (
    <Stack gap={compact ? '3' : '4'} containerType="inline-size">
      <VisuallyHidden aria-live="polite">{status}</VisuallyHidden>
      {onSaveGrid && (
        <BeatGridModal
          open={gridOpen}
          onClose={() => setGridOpen(false)}
          player={player}
          savedGrid={savedGrid}
          onSave={onSaveGrid}
          loopOn={loopOn}
          onToggleLoop={toggleLoop}
        />
      )}

      {/* ── Transport ── */}
      {compact ? (
        <CompactTransport
          playing={player.playing}
          loading={loading}
          ready={ready}
          position={player.position}
          duration={duration}
          loopOn={loopOn}
          pitch={pitch}
          musicalKey={songData.initialKey ?? null}
          metronomeOn={metronomeOn}
          metronomeTitle={metronomeTitle}
          onRestart={() => player.seek(region && loopOn ? region.a : 0)}
          onPlayPause={player.playing ? player.pause : player.play}
          onToggleLoop={toggleLoop}
          onToggleMetronome={toggleMetronome}
          onOpenGrid={onSaveGrid && (() => setGridOpen(true))}
          onPitch={changePitch}
        />
      ) : (
        <Flex wrap="wrap" align="center" columnGap="6" rowGap="3">
          <Stack gap="0.5" flex="1 1 10rem" minW="0" aria-hidden>
            <Text textStyle="caption">{status}</Text>
            <Text textStyle="title.item" truncate>
              {songData.title}
            </Text>
            <Text fontSize="xs" color="fg.muted" truncate>
              {songData.artist ? `${songData.artist} · ` : ''}
              {songData.stems.length} stems
            </Text>
          </Stack>

          {playControls}

          <HStack gap="3" wrap="wrap">
            {loopButton}
            {metronomeButton}
            {gridButton}

            <HStack gap="1" p="1" rounded="chip" bg="bg.subtle" borderWidth="1px">
              <Text textStyle="caption" px="2">
                KEY
              </Text>
              <IconButton
                size="xs"
                variant="ghost"
                aria-label="ลดคีย์ครึ่งเสียง"
                disabled={pitch <= -PITCH_RANGE}
                onClick={() => changePitch(pitch - 1)}
              >
                <Minus />
              </IconButton>
              <Button
                size="xs"
                variant="ghost"
                h="auto"
                minW="16"
                py="0.5"
                flexDirection="column"
                gap="0"
                aria-label={`เปลี่ยนคีย์ ${formatSemitones(pitch)} ครึ่งเสียง กดเพื่อกลับเป็น 0`}
                title="กดเพื่อกลับเป็น 0"
                onClick={() => changePitch(0)}
              >
                <Text
                  as="span"
                  fontFamily="mono"
                  fontSize="md"
                  fontWeight="bold"
                  color={pitch ? 'accent.fg' : 'fg.default'}
                >
                  {formatSemitones(pitch)}
                </Text>
                <Text as="span" fontSize="2xs" color="fg.muted" fontWeight="normal">
                  {songData.initialKey
                    ? `คีย์ ${transposeKey(songData.initialKey, pitch)}`
                    : 'semitones'}
                </Text>
              </Button>
              <IconButton
                size="xs"
                variant="ghost"
                aria-label="เพิ่มคีย์ครึ่งเสียง"
                disabled={pitch >= PITCH_RANGE}
                onClick={() => changePitch(pitch + 1)}
              >
                <Plus />
              </IconButton>
            </HStack>

            <MasterVolume value={player.masterVolume} onChange={player.setMasterVolume} />
          </HStack>
        </Flex>
      )}

      {player.error && (
        <Text fontSize="xs" color="fg.error">
          {player.error}
        </Text>
      )}

      {/* ── Waveform ── */}
      <Waveform
        peaks={player.peaks}
        position={player.position}
        duration={duration}
        ready={ready}
        height={compact ? '12' : '16'}
        hint={loading ? status : 'กด ▶ เพื่อโหลดเสียงและคลื่นเสียง'}
        region={region}
        loopOn={loopOn}
        onSeek={player.seek}
        onRegionChange={setRegion}
      />

      {compact ? (
        /* ── One strip per stem ── */
        <Stack gap="1">
          {STEM_NAMES.map((name) => {
            const m = player.mix[name]
            const silent = anySolo ? !m.solo : m.muted
            const label = STEM_LABEL[name]
            const dim = { opacity: silent ? 0.45 : 1, transition: 'opacity 0.15s' }
            return (
              <HStack key={name} gap="1.5" minH="8">
                <Box
                  boxSize="2.5"
                  rounded="full"
                  flexShrink={0}
                  bg={`${STEM_COLOR[name]}.solid`}
                  {...dim}
                />
                <Text w="11" flexShrink={0} fontSize="sm" fontWeight="semibold" truncate {...dim}>
                  {label}
                </Text>
                <MuteSolo
                  label={label}
                  muted={m.muted}
                  solo={m.solo}
                  onMute={() => player.setMix(name, { muted: !m.muted })}
                  onSolo={() => player.setMix(name, { solo: !m.solo })}
                  size="2xs"
                  w="6"
                />
                <Slider.Root
                  flex="1"
                  minW="0"
                  size="sm"
                  colorPalette={STEM_COLOR[name]}
                  min={0}
                  max={100}
                  step={0.5}
                  value={[gainToFader(m.volume)]}
                  onValueChange={(e) => player.setMix(name, { volume: faderToGain(e.value[0]) })}
                  getAriaValueText={(d) => formatDb(faderToGain(d.value))}
                  aria-label={[`ระดับเสียง${label}`]}
                  {...dim}
                >
                  <Slider.Control>
                    <Slider.Track>
                      <Slider.Range />
                    </Slider.Track>
                    <Slider.Thumbs />
                  </Slider.Control>
                </Slider.Root>
                <Text
                  w="10"
                  flexShrink={0}
                  textAlign="right"
                  fontFamily="mono"
                  fontSize="xs"
                  fontVariantNumeric="tabular-nums"
                  color="fg.muted"
                  aria-hidden
                >
                  {formatDb(m.volume).replace(' dB', '')}
                </Text>
              </HStack>
            )
          })}
          <Box pt="1" mt="1" borderTopWidth="1px">
            <MasterVolume compact value={player.masterVolume} onChange={player.setMasterVolume} />
          </Box>
        </Stack>
      ) : (
        /* ── One fader card per stem ── */
        <Grid gap="2" templateColumns="repeat(2, minmax(0, 1fr))" css={GRID_COLUMNS}>
          {STEM_NAMES.map((name) => {
            const m = player.mix[name]
            const silent = anySolo ? !m.solo : m.muted
            const label = STEM_LABEL[name]
            return (
              <Stack
                key={name}
                gap="2"
                p="2"
                minW="0"
                rounded="inset"
                bg="bg.subtle"
                borderWidth="1px"
              >
                <Stack gap="2" opacity={silent ? 0.45 : 1} transition="opacity 0.15s">
                  <HStack gap="1.5" minW="0">
                    <Badge
                      size="sm"
                      variant="subtle"
                      colorPalette={STEM_COLOR[name]}
                      fontFamily="mono"
                      flexShrink={0}
                    >
                      {STEM_CODE[name]}
                    </Badge>
                    <Text fontSize="sm" fontWeight="semibold" truncate>
                      {label}
                    </Text>
                  </HStack>

                  <Fader
                    label={label}
                    colorPalette={STEM_COLOR[name]}
                    gain={m.volume}
                    onChange={(volume) => player.setMix(name, { volume })}
                  />

                  <Text
                    textAlign="center"
                    py="1"
                    rounded="chip"
                    bg="bg.panel"
                    fontFamily="mono"
                    fontSize="xs"
                    fontWeight="semibold"
                    fontVariantNumeric="tabular-nums"
                    whiteSpace="nowrap"
                  >
                    {formatDb(m.volume)}
                  </Text>
                </Stack>

                <Grid templateColumns="repeat(2, minmax(0, 1fr))" gap="1">
                  <MuteSolo
                    label={label}
                    muted={m.muted}
                    solo={m.solo}
                    onMute={() => player.setMix(name, { muted: !m.muted })}
                    onSolo={() => player.setMix(name, { solo: !m.solo })}
                  />
                </Grid>
              </Stack>
            )
          })}
        </Grid>
      )}
    </Stack>
  )
}

/** Hide the total time when the inspector is narrower than this (it's also on the time scale). */
const HIDE_TOTAL = '@container (max-width: 18rem)'

/**
 * Transport for the narrow inspector, in one row (it only wraps if the pane is squeezed
 * below what the controls need, so nothing ever overlaps):
 *   ⏮ ▶ 1:51 / 3:15 [loop][metronome][grid]  ·····  KEY [−] +0 [+]
 */
function CompactTransport({
  playing,
  loading,
  ready,
  position,
  duration,
  loopOn,
  pitch,
  musicalKey,
  metronomeOn,
  metronomeTitle,
  onRestart,
  onPlayPause,
  onToggleLoop,
  onToggleMetronome,
  onOpenGrid,
  onPitch
}: {
  playing: boolean
  loading: boolean
  ready: boolean
  position: number
  duration: number
  loopOn: boolean
  pitch: number
  musicalKey: MusicalKey | null
  metronomeOn: boolean
  metronomeTitle: string
  onRestart: () => void
  onPlayPause: () => void
  onToggleLoop: () => void
  onToggleMetronome: () => void
  /** Opens the beat-grid editor; no button without it */
  onOpenGrid?: () => void
  onPitch: (semitones: number) => void
}): React.JSX.Element {
  const keyName = musicalKey ? ` (คีย์ ${transposeKey(musicalKey, pitch)})` : ''
  return (
    <Flex align="center" wrap="wrap" columnGap="1" rowGap="2">
      {/* Left: restart · play · time */}
      <HStack gap="1" minW="0">
        <IconButton
          size="2xs"
          variant="ghost"
          aria-label="กลับไปต้นเพลง (0:00)"
          title="กลับไปต้นเพลง (0:00)"
          onClick={onRestart}
        >
          <SkipBack />
        </IconButton>
        <IconButton
          size="xs"
          rounded="full"
          colorPalette="accent"
          aria-label={playing ? 'หยุด' : 'เล่น'}
          loading={loading}
          onClick={onPlayPause}
        >
          {playing ? <Pause /> : <Play />}
        </IconButton>
        <Text
          px="1"
          whiteSpace="nowrap"
          fontFamily="mono"
          fontSize="xs"
          fontVariantNumeric="tabular-nums"
          color="fg.muted"
        >
          <Text as="b" color="accent.fg">
            {formatClock(Math.floor(position))}
          </Text>
          <Text as="span" css={{ [HIDE_TOTAL]: { display: 'none' } }}>
            {' '}
            / {duration ? formatClock(Math.round(duration)) : '–:––'}
          </Text>
        </Text>
      </HStack>

      {/* Next: A–B loop */}
      <IconButton
        size="2xs"
        variant={loopOn ? 'subtle' : 'ghost'}
        colorPalette={loopOn ? 'accent' : 'gray'}
        aria-pressed={loopOn}
        aria-label="เล่นวนช่วง A–B"
        disabled={!ready}
        title={ready ? 'เล่นวนช่วง A–B (ลากหมุด A / B บนคลื่นเสียง)' : 'กด ▶ เพื่อโหลดเสียงก่อน'}
        onClick={onToggleLoop}
      >
        <Repeat />
      </IconButton>
      <IconButton
        size="2xs"
        variant={metronomeOn ? 'solid' : 'ghost'}
        colorPalette={metronomeOn ? 'metro' : 'gray'}
        aria-pressed={metronomeOn}
        aria-label="เมโทรนอม"
        title={metronomeTitle}
        onClick={onToggleMetronome}
      >
        <Metronome />
      </IconButton>
      {onOpenGrid && (
        <IconButton
          size="2xs"
          variant="ghost"
          aria-label="Sync Grid: จัดตารางจังหวะ"
          title="Sync Grid: จัดตารางจังหวะให้ตรงกับเพลง"
          onClick={onOpenGrid}
        >
          <Grid3x3 />
        </IconButton>
      )}

      {/* Right: key */}
      <HStack gap="0.5" ms="auto" title={`เปลี่ยนคีย์${keyName}`}>
        <Text textStyle="caption" pe="1">
          KEY
        </Text>
        <IconButton
          size="2xs"
          variant="outline"
          aria-label="ลดคีย์ครึ่งเสียง"
          disabled={pitch <= -PITCH_RANGE}
          onClick={() => onPitch(pitch - 1)}
        >
          <Minus />
        </IconButton>
        <Button
          size="2xs"
          variant="ghost"
          minW="8"
          px="1"
          fontFamily="mono"
          fontWeight="bold"
          color={pitch ? 'accent.fg' : 'fg.default'}
          aria-label={`เปลี่ยนคีย์ ${formatSemitones(pitch)} ครึ่งเสียง${keyName} กดเพื่อกลับเป็น 0`}
          title={`กดเพื่อกลับเป็น 0${keyName}`}
          onClick={() => onPitch(0)}
        >
          {formatSemitones(pitch)}
        </Button>
        <IconButton
          size="2xs"
          variant="outline"
          aria-label="เพิ่มคีย์ครึ่งเสียง"
          disabled={pitch >= PITCH_RANGE}
          onClick={() => onPitch(pitch + 1)}
        >
          <Plus />
        </IconButton>
      </HStack>
    </Flex>
  )
}

/**
 * Master volume, shown 0–100 (the hook's 0–1 gain after the stem mix; starts at 80).
 * The speaker icon mutes, and clicking it again brings back the last level.
 */
function MasterVolume({
  value,
  onChange,
  compact
}: {
  value: number
  onChange: (volume: number) => void
  /** Full-width strip for the inspector, lined up with the stem strips */
  compact?: boolean
}): React.JSX.Element {
  const [lastAudible, setLastAudible] = useState(DEFAULT_MASTER_VOLUME)
  const percent = Math.round(value * 100)
  const Icon = value === 0 ? VolumeX : value < 0.34 ? Volume : value < 0.67 ? Volume1 : Volume2

  function toggleMute(): void {
    if (value > 0) {
      setLastAudible(value)
      onChange(0)
    } else onChange(lastAudible || DEFAULT_MASTER_VOLUME)
  }

  const muteButton = (
    <IconButton
      size={compact ? '2xs' : 'xs'}
      variant="ghost"
      flexShrink={0}
      aria-label={value === 0 ? 'เปิดเสียง Master' : 'ปิดเสียง Master'}
      title={value === 0 ? 'เปิดเสียง' : 'ปิดเสียง'}
      color={value === 0 ? 'fg.error' : undefined}
      onClick={toggleMute}
    >
      <Icon />
    </IconButton>
  )

  const slider = (
    <Slider.Root
      flex="1"
      minW={compact ? '0' : '24'}
      size="sm"
      colorPalette="accent"
      min={0}
      max={100}
      step={1}
      value={[percent]}
      onValueChange={(e) => onChange(e.value[0] / 100)}
      getAriaValueText={(d) => `${d.value}%`}
      aria-label={['Master volume']}
    >
      <Slider.Control>
        <Slider.Track>
          <Slider.Range />
        </Slider.Track>
        <Slider.Thumbs />
      </Slider.Control>
    </Slider.Root>
  )

  const readout = (
    <Text
      w={compact ? '10' : '8'}
      flexShrink={0}
      textAlign="right"
      fontFamily="mono"
      fontSize="xs"
      fontWeight="semibold"
      fontVariantNumeric="tabular-nums"
      color={value === 0 ? 'fg.muted' : 'fg.default'}
      aria-hidden
    >
      {percent}
    </Text>
  )

  if (compact)
    return (
      <HStack gap="1.5" minH="8">
        <Text
          minW="11"
          ms="4"
          flexShrink={0}
          whiteSpace="nowrap"
          fontSize="sm"
          fontWeight="semibold"
        >
          Master
        </Text>
        {muteButton}
        {slider}
        {readout}
      </HStack>
    )

  return (
    <HStack gap="1" ps="1" pe="3" h="control.h" rounded="chip" bg="bg.subtle" borderWidth="1px">
      <Text textStyle="caption" px="2" flexShrink={0} whiteSpace="nowrap">
        MASTER
      </Text>
      {muteButton}
      <Box w="28">{slider}</Box>
      {readout}
    </HStack>
  )
}

/** The M and S buttons of one stem (a fragment: the parent lays them out). */
function MuteSolo({
  label,
  muted,
  solo,
  onMute,
  onSolo,
  w,
  size = 'xs'
}: {
  label: string
  muted: boolean
  solo: boolean
  onMute: () => void
  onSolo: () => void
  /** Fixed width per button; fills its cell when left out */
  w?: string
  size?: '2xs' | 'xs'
}): React.JSX.Element {
  return (
    <>
      <Button
        size={size}
        px="0"
        w={w}
        flexShrink={0}
        variant={muted ? 'solid' : 'outline'}
        colorPalette={muted ? 'danger' : 'gray'}
        aria-pressed={muted}
        aria-label={`ปิดเสียง${label}`}
        title={`ปิดเสียง${label}`}
        onClick={onMute}
      >
        M
      </Button>
      <Button
        size={size}
        px="0"
        w={w}
        flexShrink={0}
        variant={solo ? 'solid' : 'outline'}
        colorPalette={solo ? 'warning' : 'gray'}
        aria-pressed={solo}
        aria-label={`ฟังเฉพาะ${label}`}
        title={`ฟังเฉพาะ${label}`}
        onClick={onSolo}
      >
        S
      </Button>
    </>
  )
}

/** Vertical volume fader with its dB scale on the left. */
function Fader({
  label,
  colorPalette,
  gain,
  onChange
}: {
  label: string
  colorPalette: string
  gain: number
  onChange: (gain: number) => void
}): React.JSX.Element {
  return (
    <HStack h="44" py="2" gap="1.5" justify="center">
      <Box position="relative" h="full" w="7" flexShrink={0} aria-hidden>
        {DB_MARKS.map((db, i) => (
          <Text
            key={db}
            position="absolute"
            right="0"
            bottom={`${100 - i * SEGMENT}%`}
            transform="translateY(50%)"
            fontFamily="mono"
            fontSize="2xs"
            lineHeight="1"
            color="fg.muted"
            whiteSpace="nowrap"
          >
            {formatMark(db)}
          </Text>
        ))}
      </Box>
      <Slider.Root
        orientation="vertical"
        thumbAlignment="center"
        h="full"
        size="md"
        colorPalette={colorPalette}
        min={0}
        max={100}
        step={0.5}
        value={[gainToFader(gain)]}
        onValueChange={(e) => onChange(faderToGain(e.value[0]))}
        getAriaValueText={(d) => formatDb(faderToGain(d.value))}
        aria-label={[`ระดับเสียง${label}`]}
      >
        <Slider.Control h="full">
          <Slider.Track>
            <Slider.Range />
          </Slider.Track>
          <Slider.Thumbs />
        </Slider.Control>
      </Slider.Root>
    </HStack>
  )
}

/**
 * Waveform overview: click (or ←/→) to seek. With a loop region, its A and B pins can be
 * dragged, or focused and moved with ←/→ (Shift: 5 s).
 */
function Waveform({
  peaks,
  position,
  duration,
  ready,
  height,
  hint,
  region,
  loopOn,
  onSeek,
  onRegionChange
}: {
  peaks: number[]
  position: number
  duration: number
  ready: boolean
  /** Size token, e.g. "16" */
  height: string
  hint: string
  region: LoopRegion | null
  loopOn: boolean
  onSeek: (seconds: number) => void
  onRegionChange: (region: LoopRegion) => void
}): React.JSX.Element {
  const pct = (t: number): number => (duration ? (t / duration) * 100 : 0)
  const played = pct(position)

  // Bars as one SVG: drawn once per load, the played part is a clipped copy on top
  const bars = useMemo(
    () => (
      <svg
        width="100%"
        height="100%"
        viewBox={`0 0 ${PEAK_COUNT} 100`}
        preserveAspectRatio="none"
        aria-hidden
      >
        {peaks.map((p, i) => {
          const h = Math.max(4, p * 92)
          return (
            <rect key={i} x={i + 0.2} width={0.6} y={50 - h / 2} height={h} fill="currentColor" />
          )
        })}
      </svg>
    ),
    [peaks]
  )

  /** Song time under the pointer; `box` is the waveform element. */
  function timeAt(box: Element, clientX: number): number {
    const rect = box.getBoundingClientRect()
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)) * duration
  }

  function moveMarker(which: 'a' | 'b', t: number): void {
    if (!region) return
    if (which === 'a')
      onRegionChange({ a: Math.max(0, Math.min(t, region.b - MIN_LOOP_LENGTH)), b: region.b })
    else
      onRegionChange({
        a: region.a,
        b: Math.min(duration, Math.max(t, region.a + MIN_LOOP_LENGTH))
      })
  }

  function onSeekKey(e: React.KeyboardEvent): void {
    const step = e.shiftKey ? 15 : 5
    if (e.key === 'ArrowLeft') onSeek(Math.max(0, position - step))
    else if (e.key === 'ArrowRight') onSeek(Math.min(duration, position + step))
    else if (e.key === 'Home') onSeek(0)
    else return
    e.preventDefault()
  }

  // Minute marks, dropping one that would crowd the end label
  const ticks: number[] = []
  for (let t = 0; t < duration - 15; t += 60) ticks.push(t)

  return (
    <Stack gap="1.5">
      <Box
        position="relative"
        h={height}
        rounded="inset"
        bg="bg.subtle"
        borderWidth="1px"
        overflow="hidden"
        cursor={ready ? 'pointer' : 'default'}
        role="slider"
        tabIndex={ready ? 0 : -1}
        aria-label="ตำแหน่งเพลง"
        aria-valuemin={0}
        aria-valuemax={Math.round(duration)}
        aria-valuenow={Math.round(position)}
        aria-valuetext={formatClock(Math.floor(position))}
        aria-disabled={!ready}
        onKeyDown={ready ? onSeekKey : undefined}
        onPointerDown={ready ? (e) => onSeek(timeAt(e.currentTarget, e.clientX)) : undefined}
      >
        {ready ? (
          <>
            {region && (
              <Box
                position="absolute"
                top="0"
                bottom="0"
                left={`${pct(region.a)}%`}
                w={`${pct(region.b - region.a)}%`}
                bg={loopOn ? 'accent.subtle' : 'transparent'}
                borderInlineWidth="1px"
                borderStyle="dashed"
                borderColor={loopOn ? 'accent.solid' : 'border.emphasized'}
              />
            )}
            <Box position="absolute" inset="1" color="border.emphasized">
              {bars}
            </Box>
            <Box
              position="absolute"
              inset="1"
              color="accent.solid"
              style={{ clipPath: `inset(0 ${100 - played}% 0 0)` }}
            >
              {bars}
            </Box>
            <Box
              position="absolute"
              top="0"
              bottom="0"
              w="0.5"
              bg="fg.default"
              style={{ left: `${played}%` }}
            />
            {region &&
              (['a', 'b'] as const).map((which) => (
                <LoopPin
                  key={which}
                  which={which}
                  left={pct(region[which])}
                  active={loopOn}
                  time={region[which]}
                  onDrag={(box, clientX) => moveMarker(which, timeAt(box, clientX))}
                  onNudge={(delta) => moveMarker(which, region[which] + delta)}
                />
              ))}
          </>
        ) : (
          <Flex h="full" align="center" justify="center" px="4">
            <Text fontSize="sm" color="fg.muted" textAlign="center">
              {hint}
            </Text>
          </Flex>
        )}
      </Box>

      {duration > 0 && (
        <Box
          position="relative"
          h="4"
          fontFamily="mono"
          fontSize="2xs"
          color="fg.muted"
          aria-hidden
        >
          {ticks.map((t) => (
            <Text
              key={t}
              as="span"
              position="absolute"
              left={`${pct(t)}%`}
              transform={t === 0 ? undefined : 'translateX(-50%)'}
            >
              {formatClock(t)}
            </Text>
          ))}
          <Text as="span" position="absolute" right="0">
            {formatClock(Math.round(duration))}
          </Text>
        </Box>
      )}
    </Stack>
  )
}

function LoopPin({
  which,
  left,
  active,
  time,
  onDrag,
  onNudge
}: {
  which: 'a' | 'b'
  left: number
  active: boolean
  time: number
  /** `box` is the waveform the pin sits in */
  onDrag: (box: Element, clientX: number) => void
  onNudge: (deltaSeconds: number) => void
}): React.JSX.Element {
  const letter = which.toUpperCase()
  return (
    <Box
      as="button"
      position="absolute"
      top="1"
      left={`${left}%`}
      transform="translateX(-50%)"
      minW="5"
      h="5"
      px="1"
      rounded="sm"
      fontSize="2xs"
      fontWeight="bold"
      lineHeight="1"
      bg={active ? 'accent.solid' : 'bg.emphasized'}
      color={active ? 'accent.contrast' : 'fg.default'}
      cursor="ew-resize"
      touchAction="none"
      aria-label={`หมุด ${letter} ของช่วงวน ที่ ${formatClock(Math.floor(time))} (ลูกศรซ้าย/ขวาเพื่อเลื่อน)`}
      onPointerDown={(e: React.PointerEvent<HTMLElement>) => {
        e.stopPropagation()
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={(e: React.PointerEvent<HTMLElement>) => {
        const box = e.currentTarget.parentElement
        if (box && e.currentTarget.hasPointerCapture(e.pointerId)) onDrag(box, e.clientX)
      }}
      onKeyDown={(e: React.KeyboardEvent) => {
        const step = e.shiftKey ? 5 : 1
        if (e.key === 'ArrowLeft') onNudge(-step)
        else if (e.key === 'ArrowRight') onNudge(step)
        else return
        e.preventDefault()
        e.stopPropagation()
      }}
    >
      {letter}
    </Box>
  )
}
