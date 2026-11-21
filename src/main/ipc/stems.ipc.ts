import type { IpcHandlers } from '@shared/ipc'
import { beatGridSchema, idSchema } from '@shared/validators'
import type { SongRepository } from '../db/songRepository'
import type { StemsService } from '../services/stemService'

export function createStemsHandlers(
  stems: StemsService,
  songs: SongRepository
): IpcHandlers['stems'] {
  return {
    tools: () => stems.tools(),
    get: (songId) => stems.get(idSchema.parse(songId)),
    process: async (songId) => {
      const song = songs.get(idSchema.parse(songId))
      if (!song.youtubeUrl) throw new Error('เพลงนี้ยังไม่มีลิงก์ YouTube')
      const tools = await stems.tools()
      if (!tools.ready) throw new Error(`ยังไม่ได้ติดตั้ง: ${tools.missing.join(', ')}`)
      return stems.process(song.id, song.youtubeUrl)
    },
    cancel: (songId) => stems.cancel(idSchema.parse(songId)),
    remove: (songId) => stems.remove(idSchema.parse(songId)),
    saveGrid: (songId, grid) => stems.saveGrid(idSchema.parse(songId), beatGridSchema.parse(grid))
  }
}
