import type { IpcHandlers } from '@shared/ipc'
import {
  idSchema,
  noteInputSchema,
  songInputSchema,
  songQuerySchema,
  youtubeLinkSchema
} from '@shared/validators'
import type { BandRepository } from '../db/bandRepository'
import type { SongRepository } from '../db/songRepository'
import type { StemsService } from '../services/stemService'
import { fetchYouTubeInfo } from '../services/youtubeService'

export function createSongHandlers(
  songs: SongRepository,
  bands: BandRepository,
  stems: StemsService
): IpcHandlers['songs'] {
  const memberBand = (memberId: number | null): number | null =>
    memberId === null ? null : bands.bandOfMember(memberId)

  return {
    list: (bandId, query) => songs.list(idSchema.parse(bandId), songQuerySchema.parse(query)),
    get: (songId) => songs.get(idSchema.parse(songId)),
    create: (bandId, input) => songs.create(idSchema.parse(bandId), songInputSchema.parse(input)),
    update: (songId, input) => songs.update(idSchema.parse(songId), songInputSchema.parse(input)),
    remove: async (songId) => {
      const songIdNum = idSchema.parse(songId)
      songs.remove(songIdNum)
      await stems.remove(songIdNum)
    },
    addNote: (songId, input) => {
      const note = noteInputSchema.parse(input)
      return songs.addNote(idSchema.parse(songId), note, memberBand(note.memberId))
    },
    updateNote: (noteId, input) => {
      const note = noteInputSchema.parse(input)
      return songs.updateNote(idSchema.parse(noteId), note, memberBand(note.memberId))
    },
    removeNote: (noteId) => songs.removeNote(idSchema.parse(noteId)),
    lookupYouTube: (url) => fetchYouTubeInfo(youtubeLinkSchema.parse(url))
  }
}
