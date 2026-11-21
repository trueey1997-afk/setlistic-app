import { useEffect, useState } from 'react'
import { Alert, Box, Button, Code, HStack, Progress, Stack, Text } from '@chakra-ui/react'
import { AudioLines, Loader2, RotateCw, Trash2, Wand2, X } from 'lucide-react'
import type { BeatGrid, Song, StemsState } from '@shared/types'
import { useAsync } from '@renderer/hooks/useAsync'
import { useRun } from '@renderer/components/toast'
import { RowAction, SectionLabel } from '@renderer/components/ui'
import { SongStemsMixer } from './SongStemsMixer'

const PHASE_LABEL = {
  download: 'กำลังดาวน์โหลดเสียงจาก YouTube…',
  separate: 'กำลังแยกเสียง 6 แทร็ก (Demucs)… อาจใช้เวลาหลายนาที'
} as const

const INSTALL_COMMANDS = [
  'python -m pip install -U yt-dlp demucs soundfile',
  'winget install Gyan.FFmpeg'
]

/**
 * Splits the song's YouTube audio into 6 stems (vocals, drums, bass, guitar, piano, other)
 * and mixes them: play together, mute / solo / volume per stem.
 */
export function StemsPanel({
  song,
  bare,
  compact
}: {
  song: Song
  /** Leave out the section label (when a fold header already names it) */
  bare?: boolean
  /** Narrow column (the inspector): the mixer uses one horizontal strip per stem */
  compact?: boolean
}): React.JSX.Element {
  const run = useRun()
  const stems = useAsync(() => window.setlistic.stems.get(song.id), `stems:${song.id}`)
  const [missing, setMissing] = useState<string[] | null>(null)
  const [checking, setChecking] = useState(false)
  const state = stems.data
  const running = state?.status === 'running'
  const setState = stems.setData

  // Poll while a job runs in the main process
  useEffect(() => {
    if (!running) return
    const timer = setInterval(async () => {
      const next = await run(window.setlistic.stems.get(song.id))
      if (next) setState(next)
    }, 1000)
    return () => clearInterval(timer)
  }, [running, song.id, run, setState])

  async function start(): Promise<void> {
    setChecking(true)
    const tools = await run(window.setlistic.stems.tools())
    setChecking(false)
    if (!tools) return
    if (!tools.ready) {
      setMissing(tools.missing)
      return
    }
    setMissing(null)
    const next = await run(window.setlistic.stems.process(song.id))
    if (next) stems.setData(next)
  }

  async function cancel(): Promise<void> {
    await run(window.setlistic.stems.cancel(song.id))
    stems.reload()
  }

  /** Optimistic: the new grid applies at once, the file is written behind it (undone on error) */
  async function saveGrid(grid: BeatGrid): Promise<boolean> {
    if (!state) return false
    setState({ ...state, grid })
    const saved = await run(window.setlistic.stems.saveGrid(song.id, grid))
    if (!saved) {
      setState(state)
      return false
    }
    return true
  }

  async function remove(): Promise<void> {
    if (!confirm('ลบไฟล์ stems ของเพลงนี้?')) return
    await run(window.setlistic.stems.remove(song.id))
    stems.reload()
  }

  return (
    <Stack as="section" gap="3">
      {(!bare || state?.status === 'ready') && (
        <HStack justify="space-between">
          {bare ? (
            <Text fontSize="xs" color="fg.muted">
              6 เสียง
            </Text>
          ) : (
            <SectionLabel display="flex" alignItems="center" gap="2">
              <AudioLines size={16} /> Stems · 6 เสียง
            </SectionLabel>
          )}
          {state?.status === 'ready' && (
            <HStack gap="0">
              <RowAction
                label="ประมวลผลใหม่"
                onClick={start}
                disabled={!song.youtubeUrl || checking}
              >
                <RotateCw />
              </RowAction>
              <RowAction label="ลบ stems" colorPalette="danger" onClick={remove}>
                <Trash2 />
              </RowAction>
            </HStack>
          )}
        </HStack>
      )}

      {missing && <MissingTools missing={missing} onRetry={start} checking={checking} />}

      {stems.error ? (
        <Text fontSize="sm" color="fg.error">
          {stems.error}
        </Text>
      ) : !state ? null : running ? (
        <Running state={state} onCancel={cancel} />
      ) : state.status === 'ready' ? (
        <>
          {song.youtubeUrl && state.sourceUrl && state.sourceUrl !== song.youtubeUrl && (
            <Alert.Root status="warning" size="sm">
              <Alert.Indicator />
              <Alert.Title fontWeight="normal">
                ลิงก์ YouTube เปลี่ยนไปหลังแยกเสียง กด ↻ เพื่อประมวลผลใหม่
              </Alert.Title>
            </Alert.Root>
          )}
          <SongStemsMixer
            key={state.stems.map((s) => s.url).join()}
            compact={compact}
            onSaveGrid={saveGrid}
            songData={{
              title: song.title,
              artist: song.artist,
              stems: state.stems,
              duration: song.durationSec,
              initialKey: song.key,
              bpm: song.bpm,
              grid: state.grid
            }}
          />
        </>
      ) : (
        <Stack gap="2">
          {state.status === 'error' && (
            <Alert.Root status="error" size="sm">
              <Alert.Indicator />
              <Alert.Content>
                <Alert.Title>แยกเสียงไม่สำเร็จ</Alert.Title>
                <Alert.Description wordBreak="break-word">{state.error}</Alert.Description>
              </Alert.Content>
            </Alert.Root>
          )}
          <Text fontSize="sm" color="fg.muted">
            {song.youtubeUrl
              ? 'แยกเสียงจาก YouTube เป็น ร้อง · กลอง · เบส · กีตาร์ · เปียโน · อื่นๆ เพื่อซ้อมเปิด/ปิดทีละเครื่อง (ทำในเครื่องนี้ ไม่อัปโหลดไปไหน)'
              : 'ใส่ลิงก์ YouTube ของเพลงก่อน (กด "แก้ไข") จึงจะแยกเสียงได้'}
          </Text>
          <Button variant="outline" disabled={!song.youtubeUrl} loading={checking} onClick={start}>
            <Wand2 /> {state.status === 'error' ? 'ลองใหม่' : 'ประมวลผล'}
          </Button>
        </Stack>
      )}
    </Stack>
  )
}

function Running({
  state,
  onCancel
}: {
  state: StemsState
  onCancel: () => void
}): React.JSX.Element {
  const phase = state.phase ?? 'download'
  return (
    <Stack gap="2">
      <HStack justify="space-between" fontSize="sm">
        <HStack gap="2" color="fg.muted">
          <Box asChild animation="spin" animationDuration="1s">
            <Loader2 size={16} />
          </Box>
          <Text>
            ขั้น {phase === 'download' ? 1 : 2}/2 · {PHASE_LABEL[phase]}
          </Text>
        </HStack>
        <Text fontFamily="mono" fontSize="xs" color="fg.muted" fontVariantNumeric="tabular-nums">
          {Math.round(state.progress * 100)}%
        </Text>
      </HStack>
      <Progress.Root
        value={state.progress * 100}
        size="sm"
        colorPalette="accent"
        aria-label="ความคืบหน้าการแยกเสียง"
      >
        <Progress.Track rounded="full" bg="bg.muted">
          <Progress.Range rounded="full" />
        </Progress.Track>
      </Progress.Root>
      <Button size="xs" variant="ghost" alignSelf="flex-end" color="fg.muted" onClick={onCancel}>
        <X /> ยกเลิก
      </Button>
    </Stack>
  )
}

function MissingTools({
  missing,
  checking,
  onRetry
}: {
  missing: string[]
  checking: boolean
  onRetry: () => void
}): React.JSX.Element {
  return (
    <Alert.Root status="warning" size="sm" alignItems="flex-start">
      <Alert.Indicator />
      <Alert.Content gap="2">
        <Alert.Title>ต้องติดตั้งก่อนใช้งาน: {missing.join(', ')}</Alert.Title>
        <Alert.Description>
          <Stack gap="2">
            <Text>เปิด Terminal แล้วรัน (ครั้งแรก Demucs จะโหลดโมเดลอีกราว 80 MB):</Text>
            {INSTALL_COMMANDS.map((cmd) => (
              <Code key={cmd} size="sm" whiteSpace="pre-wrap" wordBreak="break-all">
                {cmd}
              </Code>
            ))}
            <Button
              size="xs"
              variant="outline"
              alignSelf="flex-start"
              loading={checking}
              onClick={onRetry}
            >
              ติดตั้งแล้ว ตรวจสอบอีกครั้ง
            </Button>
          </Stack>
        </Alert.Description>
      </Alert.Content>
    </Alert.Root>
  )
}
