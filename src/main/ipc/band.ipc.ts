import type { IpcHandlers } from '@shared/ipc'
import { bandNameSchema, idSchema, memberInputSchema } from '@shared/validators'
import type { BandRepository } from '../db/bandRepository'

export function createBandHandlers(bands: BandRepository): IpcHandlers['bands'] {
  return {
    list: () => bands.list(),
    get: (bandId) => bands.get(idSchema.parse(bandId)),
    create: (bandName) => bands.create(bandNameSchema.parse(bandName)),
    rename: (bandId, bandName) =>
      bands.rename(idSchema.parse(bandId), bandNameSchema.parse(bandName)),
    remove: (bandId) => bands.remove(idSchema.parse(bandId)),
    addMember: (bandId, input) =>
      bands.addMember(idSchema.parse(bandId), memberInputSchema.parse(input)),
    updateMember: (memberId, input) =>
      bands.updateMember(idSchema.parse(memberId), memberInputSchema.parse(input)),
    removeMember: (memberId) => bands.removeMember(idSchema.parse(memberId))
  }
}
