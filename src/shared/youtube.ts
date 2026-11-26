// YouTube's anonymous playlist endpoint accepts at most 50 video ids.
export const YOUTUBE_PLAYLIST_LIMIT = 50

const VIDEO_ID = /^[\w-]{11}$/

/** Extracts the video id from watch, youtu.be, shorts, embed and live URLs. */
export function getYouTubeId(url?: string | null): string | null {
  if (!url) return null
  let id: string | null = null
  try {
    const u = new URL(url)
    if (u.hostname === 'youtu.be') {
      id = u.pathname.slice(1)
    } else if (u.hostname.endsWith('youtube.com')) {
      if (u.pathname === '/watch') id = u.searchParams.get('v')
      else id = /^\/(?:shorts|embed|live)\/([\w-]+)/.exec(u.pathname)?.[1] ?? null
    }
  } catch {
    return null
  }
  return id && VIDEO_ID.test(id) ? id : null
}

export interface YouTubePlaylist {
  /** Opens youtube.com with every video queued in setlist order. */
  url: string
  videoCount: number
  /** Songs skipped because they have no (valid) YouTube link. */
  missingCount: number
  /** True when there are more than YOUTUBE_PLAYLIST_LIMIT videos. */
  truncated: boolean
}

/**
 * Builds a play-in-order YouTube playlist from songs' links, without a Google account or
 * API key. `watch_videos` is an unofficial but long-standing YouTube endpoint that creates
 * a temporary playlist each time the link is opened.
 */
export function buildYouTubePlaylist(
  songs: { youtubeUrl?: string | null }[]
): YouTubePlaylist | null {
  const ids = songs.map((s) => getYouTubeId(s.youtubeUrl)).filter((id): id is string => !!id)
  if (ids.length === 0) return null
  const used = ids.slice(0, YOUTUBE_PLAYLIST_LIMIT)
  return {
    // Commas are encoded: Android chat apps end the tappable link at a bare ","
    url: `https://www.youtube.com/watch_videos?video_ids=${used.join('%2C')}`,
    videoCount: used.length,
    missingCount: songs.length - ids.length,
    truncated: ids.length > used.length
  }
}

/** What a YouTube link tells us about the song (fetched by the main process). */
export interface YouTubeInfo {
  videoId: string
  /** The clip's title as uploaded */
  title: string
  /** Channel name */
  channel: string | null
  /** Seconds; null when YouTube didn't say (live streams, or only the oEmbed fallback worked) */
  durationSec: number | null
}

/** Bracketed bits of a clip title that aren't part of the song name. */
const NOISE =
  /\s*[([【「]([^)\]】」]*?(official|mv|m\/v|music video|audio|lyrics?|visuali[sz]er|video|เนื้อเพลง|คาราโอเกะ|karaoke|hd|4k|live|teaser)[^)\]】」]*)[)\]】」]/gi

/** "Artist - Topic" / "ArtistVEVO" / "Artist Official" → "Artist" */
function cleanChannel(channel: string): string {
  return channel
    .replace(/\s*-\s*Topic$/i, '')
    .replace(/VEVO$/i, '')
    .replace(/\s+official$/i, '')
    .trim()
}

/** Same name, ignoring case, spaces and punctuation ("LuisFonsi" = "Luis Fonsi") */
const same = (a: string, b: string): boolean => {
  const norm = (s: string): string => s.replace(/[\s\p{P}]/gu, '')
  return norm(a).localeCompare(norm(b), undefined, { sensitivity: 'base' }) === 0
}

/**
 * Best guess at the song title and artist from a clip: drops "(Official MV)"-style tags, and
 * when the title reads "A - B" with one side matching the channel, splits it there.
 * The artist is only guessed when something backs it up (that match, or a "- Topic" channel).
 */
export function suggestSongFields(info: YouTubeInfo): { title: string; artist: string | null } {
  const title = info.title.replace(NOISE, '').replace(/\s+/g, ' ').trim() || info.title.trim()
  const channel = info.channel ? cleanChannel(info.channel) : ''
  const parts = title.split(/\s+[-–—|]\s+/)
  if (parts.length === 2 && channel) {
    const [a, b] = parts.map((p) => p.trim())
    if (same(a, channel)) return { title: b, artist: a }
    if (same(b, channel)) return { title: a, artist: b }
  }
  const topic = !!info.channel && /\s-\s*Topic$/i.test(info.channel)
  return { title, artist: topic ? channel : null }
}
