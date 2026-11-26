import { net } from 'electron'
import type { YouTubeInfo } from '@shared/youtube'

const TIMEOUT_MS = 10_000

const HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36',
  'Accept-Language': 'th,en;q=0.8',
  // Skips the EU cookie-consent interstitial, which has no video data
  Cookie: 'SOCS=CAI; CONSENT=YES+cb'
}

/**
 * Title, channel and length of a YouTube video, without an API key: reads the
 * `videoDetails` YouTube embeds in its watch page. If that page can't be read (layout
 * change, consent wall), falls back to the public oEmbed endpoint, which has the title and
 * channel but no length.
 */
export async function fetchYouTubeInfo(videoId: string): Promise<YouTubeInfo> {
  const fromPage = await fromWatchPage(videoId).catch(() => null)
  if (fromPage) return fromPage
  const fromOEmbed = await fromOEmbedEndpoint(videoId).catch(() => null)
  if (fromOEmbed) return fromOEmbed
  throw new Error(
    'ดึงข้อมูลจาก YouTube ไม่ได้ (ตรวจการเชื่อมต่ออินเทอร์เน็ต หรือคลิปอาจเป็นส่วนตัว/ถูกลบ)'
  )
}

async function get(url: string): Promise<Response> {
  const res = await net.fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res
}

/** A JSON string field inside `text` (`"name":"..."`), unescaped. */
function stringField(text: string, name: string): string | null {
  const m = new RegExp(`"${name}":"((?:[^"\\\\]|\\\\.)*)"`).exec(text)
  if (!m) return null
  try {
    return JSON.parse(`"${m[1]}"`) as string
  } catch {
    return null
  }
}

async function fromWatchPage(videoId: string): Promise<YouTubeInfo | null> {
  const html = await (await get(`https://www.youtube.com/watch?v=${videoId}&hl=th`)).text()
  const start = html.indexOf('"videoDetails":{')
  if (start < 0) return null
  // videoDetails is small; its fields come well within this window
  const details = html.slice(start, start + 20_000)
  if (stringField(details, 'videoId') !== videoId) return null
  const title = stringField(details, 'title')
  if (!title) return null
  const seconds = Number(stringField(details, 'lengthSeconds'))
  return {
    videoId,
    title,
    channel: stringField(details, 'author'),
    durationSec: Number.isFinite(seconds) && seconds > 0 ? seconds : null
  }
}

async function fromOEmbedEndpoint(videoId: string): Promise<YouTubeInfo | null> {
  const watch = encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)
  const res = await get(`https://www.youtube.com/oembed?url=${watch}&format=json`)
  const data = (await res.json()) as { title?: unknown; author_name?: unknown }
  if (typeof data.title !== 'string' || !data.title) return null
  return {
    videoId,
    title: data.title,
    channel: typeof data.author_name === 'string' ? data.author_name : null,
    durationSec: null
  }
}
