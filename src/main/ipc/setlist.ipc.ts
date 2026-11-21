import type { IpcHandlers } from '@shared/ipc'
import {
  idSchema,
  playedSchema,
  practiceStatusSchema,
  setlistInputSchema,
  setlistItemInputSchema,
  setlistOrderSchema
} from '@shared/validators'
import type { SetlistRepository } from '../db/setlistRepository'

export function createSetlistHandlers(setlists: SetlistRepository): IpcHandlers['setlists'] {
  return {
    list: (bandId) => setlists.list(idSchema.parse(bandId)),
    get: (setlistId) => setlists.get(idSchema.parse(setlistId)),
    create: (bandId, input) =>
      setlists.create(idSchema.parse(bandId), setlistInputSchema.parse(input)),
    update: (setlistId, input) =>
      setlists.update(idSchema.parse(setlistId), setlistInputSchema.parse(input)),
    remove: (setlistId) => setlists.remove(idSchema.parse(setlistId)),
    addSong: (setlistId, songId) =>
      setlists.addSong(idSchema.parse(setlistId), idSchema.parse(songId)),
    updateItem: (itemId, input) =>
      setlists.updateItem(idSchema.parse(itemId), setlistItemInputSchema.parse(input)),
    removeItem: (itemId) => setlists.removeItem(idSchema.parse(itemId)),
    reorder: (setlistId, itemIds) =>
      setlists.reorder(idSchema.parse(setlistId), setlistOrderSchema.parse(itemIds)),
    setProgress: (itemId, memberId, status) =>
      setlists.setProgress(
        idSchema.parse(itemId),
        idSchema.parse(memberId),
        practiceStatusSchema.parse(status)
      ),
    setPlayed: (itemId, played) =>
      setlists.setPlayed(idSchema.parse(itemId), playedSchema.parse(played))
  }
}
