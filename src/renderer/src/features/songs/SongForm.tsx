import { useRef, useState } from 'react'
import {
  Box,
  Button,
  chakra,
  Grid,
  HStack,
  Input,
  NativeSelect,
  SegmentGroup,
  Stack,
  Text,
  Textarea
} from '@chakra-ui/react'
import { CircleAlert, CircleCheck, DownloadCloud, LoaderCircle, Sparkles } from 'lucide-react'
import {
  MUSICAL_KEYS,
  SONG_STATUSES,
  SONG_STATUS_LABEL,
  type MusicalKey,
  type Song,
  type SongInput,
  type SongStatus
} from '@shared/types'
import { formatClock, parseClock } from '@shared/format'
import { getYouTubeId, suggestSongFields } from '@shared/youtube'
import { KeyChords } from './KeyChords'
import { Dialog, Field } from '@renderer/components/ui'

export function SongFormDialog({
  bandId,
  song,
  open,
  onClose,
  onSaved
}: {
  bandId: number
  /** Edit this song; omit to add a new one. */
  song?: Song
  open: boolean
  onClose: () => void
  onSaved: (song: Song) => void
}): React.JSX.Element {
  return (
    <Dialog open={open} onClose={onClose} title={song ? 'แก้ไขเพลง' : 'เพิ่มเพลง'}>
      {/* Remount per song so the fields start from that song's values */}
      <SongForm
        key={song?.id ?? 'new'}
        bandId={bandId}
        song={song}
        onCancel={onClose}
        onSaved={onSaved}
      />
    </Dialog>
  )
}

function SongForm({
  bandId,
  song,
  onCancel,
  onSaved
}: {
  bandId: number
  song?: Song
  onCancel: () => void
  onSaved: (song: Song) => void
}): React.JSX.Element {
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [key, setKey] = useState<MusicalKey | ''>(song?.key ?? '')
  const { linkRef, titleRef, artistRef, durationRef, ...youtube } = useYouTubeAutofill(
    song?.youtubeUrl
  )

  async function onSubmit(e: React.FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const str = (name: string): string => String(f.get(name) ?? '').trim()

    const durationSec = parseClock(str('duration'))
    if (durationSec === undefined) {
      setError('ความยาวเพลงให้ใส่แบบ 4:05')
      return
    }

    const input: SongInput = {
      title: str('title'),
      artist: str('artist'),
      key: (str('key') || null) as MusicalKey | null,
      bpm: str('bpm') ? Number(str('bpm')) : null,
      durationSec,
      youtubeUrl: str('youtubeUrl'),
      chordUrl: str('chordUrl'),
      status: str('status') as SongStatus,
      tags: [
        ...new Set(
          str('tags')
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean)
        )
      ],
      // No editor for this any more; keep whatever the song already has
      content: song?.content ?? '',
      notes: str('notes')
    }

    setSaving(true)
    setError(null)
    try {
      const saved = song
        ? await window.setlistic.songs.update(song.id, input)
        : await window.setlistic.songs.create(bandId, input)
      onSaved(saved)
    } catch (err) {
      setError((err as Error).message)
      setSaving(false)
    }
  }

  return (
    <chakra.form onSubmit={onSubmit} display="flex" flexDirection="column" gap="5">
      {/* ── 1. YouTube link: paste first, the rest fills itself ── */}
      <Stack as="section" gap="2" p="3" rounded="inset" borderWidth="1px" bg="bg.subtle">
        <Field label="ลิงก์ YouTube">
          <HStack gap="2" w="full">
            <Input
              ref={linkRef}
              name="youtubeUrl"
              type="url"
              bg="bg.panel"
              placeholder="https://youtu.be/..."
              defaultValue={song?.youtubeUrl}
              autoFocus={!song}
              onPaste={youtube.onPaste}
              onBlur={youtube.onBlur}
              onKeyDown={(e) => {
                // Enter here fetches the clip's details instead of saving the form
                if (e.key === 'Enter') {
                  e.preventDefault()
                  youtube.fetchNow()
                }
              }}
            />
            <Button
              type="button"
              variant="outline"
              bg="bg.panel"
              flexShrink={0}
              loading={youtube.status.kind === 'loading'}
              loadingText="กำลังดึง…"
              title="ดึงชื่อคลิปและความยาวจาก YouTube มาใส่ (แทนที่ค่าที่กรอกไว้)"
              onClick={youtube.fetchNow}
            >
              <DownloadCloud /> ดึงข้อมูล
            </Button>
          </HStack>
        </Field>
        <LookupMessage status={youtube.status} />
      </Stack>

      {/* ── 2. The song ── */}
      <Stack as="section" gap="3">
        <Text as="h3" textStyle="label">
          ข้อมูลเพลง
        </Text>
        <Grid templateColumns="repeat(2, minmax(0, 1fr))" gap="3">
          <Field label="ชื่อเพลง" required>
            <Input
              ref={titleRef}
              name="title"
              maxLength={200}
              defaultValue={song?.title}
              autoFocus={!!song}
            />
          </Field>
          <Field label="ศิลปิน">
            <Input ref={artistRef} name="artist" maxLength={200} defaultValue={song?.artist} />
          </Field>
        </Grid>
        <Grid templateColumns="repeat(3, minmax(0, 1fr)) auto" gap="3" alignItems="end">
          <Field label="คีย์">
            <NativeSelect.Root>
              <NativeSelect.Field
                name="key"
                value={key}
                onChange={(e) => setKey(e.target.value as MusicalKey | '')}
              >
                <option value="">–</option>
                {MUSICAL_KEYS.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </NativeSelect.Field>
              <NativeSelect.Indicator />
            </NativeSelect.Root>
          </Field>
          <Field label="BPM">
            <Input
              name="bpm"
              type="number"
              min={20}
              max={400}
              placeholder="120"
              fontVariantNumeric="tabular-nums"
              defaultValue={song?.bpm ?? ''}
            />
          </Field>
          <Field label="ความยาว">
            <Input
              ref={durationRef}
              name="duration"
              placeholder="นาที:วินาที"
              fontVariantNumeric="tabular-nums"
              defaultValue={song?.durationSec != null ? formatClock(song.durationSec) : ''}
            />
          </Field>
          <Field label="สถานะ">
            <SegmentGroup.Root
              size="sm"
              name="status"
              defaultValue={song?.status ?? 'learning'}
              aria-label="สถานะเพลง"
            >
              <SegmentGroup.Indicator />
              <SegmentGroup.Items items={STATUS_ITEMS} />
            </SegmentGroup.Root>
          </Field>
        </Grid>
        <KeyChords musicalKey={key || null} />
      </Stack>

      {/* ── 3. For practice ── */}
      <Stack as="section" gap="3">
        <Text as="h3" textStyle="label">
          สำหรับซ้อม
        </Text>
        <Grid templateColumns="repeat(2, minmax(0, 1fr))" gap="3" alignItems="start">
          <Field label="ลิงก์คอร์ด / Sheet">
            <Input
              name="chordUrl"
              type="url"
              placeholder="https://..."
              defaultValue={song?.chordUrl}
            />
          </Field>
          <Field label="แท็ก" helperText="คั่นแต่ละแท็กด้วย ,">
            <Input
              name="tags"
              placeholder="เพลงช้า, เปิดงาน"
              defaultValue={song?.tags.join(', ')}
            />
          </Field>
        </Grid>
        <Field label="โน้ตย่อ">
          <Textarea
            name="notes"
            rows={3}
            autoresize
            maxH="40"
            maxLength={5_000}
            defaultValue={song?.notes}
            placeholder="เช่น เข้าเพลงด้วยกลองนับ 4 / ท่อนจบเล่นซ้ำ 2 รอบ"
          />
        </Field>
      </Stack>

      {/* ── Footer ── */}
      <Stack gap="3" pt="4" borderTopWidth="1px">
        {error && (
          <HStack
            role="alert"
            gap="2"
            rounded="chip"
            bg="danger.subtle"
            color="fg.error"
            px="3"
            py="2"
            fontSize="sm"
          >
            <CircleAlert size={16} />
            <Text>{error}</Text>
          </HStack>
        )}
        <HStack justify="flex-end" gap="2">
          <Button type="button" variant="ghost" onClick={onCancel}>
            ยกเลิก
          </Button>
          <Button type="submit" colorPalette="accent" minW="24" loading={saving}>
            {song ? 'บันทึก' : 'เพิ่มเพลง'}
          </Button>
        </HStack>
      </Stack>
    </chakra.form>
  )
}

const STATUS_ITEMS = SONG_STATUSES.map((s) => ({ value: s, label: SONG_STATUS_LABEL[s] }))

/** One line under the YouTube link: a hint, then what the lookup found (or why it failed). */
function LookupMessage({ status }: { status: LookupStatus }): React.JSX.Element {
  const { kind, message } = status
  const Icon =
    kind === 'loading'
      ? LoaderCircle
      : kind === 'done'
        ? CircleCheck
        : kind === 'error'
          ? CircleAlert
          : Sparkles
  return (
    <HStack
      aria-live="polite"
      gap="1.5"
      align="flex-start"
      fontSize="xs"
      color={kind === 'error' ? 'fg.error' : kind === 'done' ? 'fg.default' : 'fg.muted'}
    >
      <Box
        as="span"
        flexShrink={0}
        mt="0.5"
        color={kind === 'done' ? 'success.fg' : undefined}
        animation={kind === 'loading' ? 'spin 1s linear infinite' : undefined}
      >
        <Icon size={14} />
      </Box>
      <Text lineClamp={2}>
        {kind === 'idle'
          ? 'แปะลิงก์แล้วจะเติมชื่อเพลง ศิลปิน และความยาวให้อัตโนมัติ (เฉพาะช่องที่ยังว่าง)'
          : message}
      </Text>
    </HStack>
  )
}

type LookupStatus = { kind: 'idle' | 'loading' | 'done' | 'error'; message: string }

/**
 * Fills the song form from its YouTube link: title (and artist when the clip makes it clear)
 * and length. Pasting a link or leaving the field fills only the empty fields; the
 * "ดึงข้อมูล" button replaces what's there. Each link is looked up once on its own.
 */
function useYouTubeAutofill(initialUrl?: string | null): {
  linkRef: React.RefObject<HTMLInputElement | null>
  titleRef: React.RefObject<HTMLInputElement | null>
  artistRef: React.RefObject<HTMLInputElement | null>
  durationRef: React.RefObject<HTMLInputElement | null>
  status: LookupStatus
  onPaste: () => void
  onBlur: () => void
  fetchNow: () => void
} {
  const linkRef = useRef<HTMLInputElement>(null)
  const titleRef = useRef<HTMLInputElement>(null)
  const artistRef = useRef<HTMLInputElement>(null)
  const durationRef = useRef<HTMLInputElement>(null)
  const [status, setStatus] = useState<LookupStatus>({ kind: 'idle', message: '' })
  /** Video last looked up (the saved song's own link counts, so opening the form doesn't fetch) */
  const lastIdRef = useRef<string | null>(getYouTubeId(initialUrl))

  async function lookup(overwrite: boolean): Promise<void> {
    const url = linkRef.current?.value.trim() ?? ''
    const id = getYouTubeId(url)
    if (!id) {
      if (overwrite)
        setStatus({
          kind: 'error',
          message: url ? 'ลิงก์ YouTube ไม่ถูกต้อง' : 'แปะลิงก์ YouTube ก่อน'
        })
      return
    }
    if (!overwrite && id === lastIdRef.current) return
    lastIdRef.current = id
    setStatus({ kind: 'loading', message: 'กำลังดึงข้อมูลจาก YouTube…' })
    try {
      const info = await window.setlistic.songs.lookupYouTube(url)
      // The link was changed while this one loaded; its own lookup will report
      if (getYouTubeId(linkRef.current?.value.trim()) !== id) return
      const guess = suggestSongFields(info)
      const filled: string[] = []
      const fill = (
        ref: React.RefObject<HTMLInputElement | null>,
        value: string | null,
        label: string
      ): void => {
        const input = ref.current
        if (!input || !value || (!overwrite && input.value.trim())) return
        input.value = value
        filled.push(label)
      }
      fill(titleRef, guess.title, 'ชื่อเพลง')
      fill(artistRef, guess.artist, 'ศิลปิน')
      fill(durationRef, info.durationSec != null ? formatClock(info.durationSec) : null, 'ความยาว')

      const length = info.durationSec != null ? ` · ${formatClock(info.durationSec)}` : ''
      const missing = info.durationSec == null ? ' (YouTube ไม่ได้บอกความยาวคลิป)' : ''
      setStatus({
        kind: 'done',
        message: filled.length
          ? `เติม${filled.join(' / ')}แล้ว จาก “${info.title}”${length}${missing}`
          : `“${info.title}”${length} · ช่องที่กรอกไว้แล้วไม่ถูกแทนที่ กด ดึงข้อมูล เพื่อแทนที่`
      })
    } catch (err) {
      // Let a retry (blur again, or the button) try this link again
      lastIdRef.current = null
      setStatus({ kind: 'error', message: (err as Error).message })
    }
  }

  return {
    linkRef,
    titleRef,
    artistRef,
    durationRef,
    status,
    // The pasted text lands in the input after this event
    onPaste: () => setTimeout(() => void lookup(false), 0),
    onBlur: () => void lookup(false),
    fetchNow: () => void lookup(true)
  }
}
