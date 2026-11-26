/**
 * Zod schemas for every value that crosses the IPC boundary. Main validates all renderer
 * input with these (the renderer is untrusted); renderer forms can reuse them for the same
 * rules and messages. Must stay free of Node/Electron/React imports.
 */
import { z } from 'zod'
import {
  INSTRUMENTS,
  MUSICAL_KEYS,
  PRACTICE_STATUSES,
  SETLIST_KINDS,
  SONG_STATUSES,
  TIME_SIGNATURES
} from './types'
import { BPM_RANGE, MIN_OFFSET_MS } from './beatGrid'
import { getYouTubeId } from './youtube'

// ── Building blocks ──

export const idSchema = z.number().int().positive()
export const textSchema = (max: number): z.ZodString => z.string().max(max)
export const nameSchema = (message: string): z.ZodString =>
  z.string().trim().min(1, message).max(120)
// Links are opened in the browser, so only http(s); empty string means "no link"
export const linkSchema = z.union([
  z.literal(''),
  z.url({ protocol: /^https?$/, message: 'ลิงก์ต้องขึ้นต้นด้วย http(s)://' })
])

// ── Bands ──

export const bandNameSchema = nameSchema('กรุณาใส่ชื่อวง')

export const memberInputSchema = z.object({
  name: nameSchema('กรุณาใส่ชื่อสมาชิก'),
  instruments: z.array(z.enum(INSTRUMENTS)).max(INSTRUMENTS.length)
})

// ── Songs ──

export const songInputSchema = z.object({
  title: z.string().trim().min(1, 'กรุณาใส่ชื่อเพลง').max(200),
  artist: textSchema(200),
  key: z.enum(MUSICAL_KEYS).nullable(),
  bpm: z.number().int().min(20).max(400).nullable(),
  durationSec: z.number().int().min(0).max(86_400).nullable(),
  youtubeUrl: linkSchema,
  chordUrl: linkSchema,
  status: z.enum(SONG_STATUSES),
  tags: z.array(z.string().trim().min(1).max(30)).max(20),
  content: textSchema(50_000),
  notes: textSchema(5_000)
})

export const songQuerySchema = z
  .object({
    search: textSchema(200).optional(),
    key: z.enum(MUSICAL_KEYS).optional(),
    status: z.enum(SONG_STATUSES).optional()
  })
  .optional()

export const noteInputSchema = z
  .object({
    memberId: idSchema.nullable(),
    instrument: z.enum(INSTRUMENTS),
    note: textSchema(1_000),
    tabUrl: linkSchema
  })
  .refine((v) => v.note.trim() || v.tabUrl, { message: 'ใส่โน้ตหรือลิงก์ Tab อย่างน้อยหนึ่งอย่าง' })

// ── Setlists ──

export const setlistInputSchema = z.object({
  name: nameSchema('กรุณาใส่ชื่อเซ็ตลิสต์'),
  kind: z.enum(SETLIST_KINDS),
  eventDate: z.iso.date().nullable(),
  eventTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'เวลาไม่ถูกต้อง')
    .nullable(),
  venue: textSchema(200),
  venueUrl: linkSchema,
  notes: textSchema(5_000)
})

export const setlistItemInputSchema = z.object({
  keyOverride: z.enum(MUSICAL_KEYS).nullable(),
  note: textSchema(500)
})

export const setlistOrderSchema = z.array(idSchema).max(500)
export const practiceStatusSchema = z.enum(PRACTICE_STATUSES)
export const playedSchema = z.boolean()

// ── Stems ──

/** A beat grid from the renderer or from disk; numbers are rounded to what the UI edits. */
export const beatGridSchema = z.object({
  bpm: z
    .number()
    .min(BPM_RANGE.min)
    .max(BPM_RANGE.max)
    .transform((n) => Math.round(n * 100) / 100),
  offsetMs: z
    .number()
    .min(MIN_OFFSET_MS)
    .max(86_400_000)
    .transform((n) => Math.round(n * 10) / 10),
  timeSignature: z.enum(TIME_SIGNATURES),
  countIn: z.boolean()
})

// ── System ──

export const copyTextSchema = textSchema(100_000)
/** Only https pages may be opened in the system browser. */
/** A YouTube video link (watch, youtu.be, shorts, embed, live); parses to the video id. */
export const youtubeLinkSchema = z
  .string()
  .max(2_000)
  .transform((url, ctx) => {
    const id = getYouTubeId(url.trim())
    if (!id) {
      ctx.addIssue({ code: 'custom', message: 'ลิงก์ YouTube ไม่ถูกต้อง' })
      return z.NEVER
    }
    return id
  })

export const externalUrlSchema = z.url({ protocol: /^https$/ })
