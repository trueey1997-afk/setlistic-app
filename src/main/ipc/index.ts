import { ipcMain, type IpcMainInvokeEvent } from 'electron'
import { ZodError } from 'zod'
import { API_METHODS, channelName, type IpcHandlers, type IpcResult } from '@shared/ipc'
import type { BandRepository } from '../db/bandRepository'
import type { SongRepository } from '../db/songRepository'
import type { SetlistRepository } from '../db/setlistRepository'
import { NotFoundError } from '../db/errors'
import type { StemsService } from '../services/stemService'
import { createBandHandlers } from './band.ipc'
import { createSongHandlers } from './song.ipc'
import { createSetlistHandlers } from './setlist.ipc'
import { createStemsHandlers } from './stems.ipc'
import { createSystemHandlers } from './system.ipc'

export function createHandlers(
  bands: BandRepository,
  songs: SongRepository,
  setlists: SetlistRepository,
  stems: StemsService
): IpcHandlers {
  return {
    bands: createBandHandlers(bands),
    songs: createSongHandlers(songs, bands, stems),
    setlists: createSetlistHandlers(setlists),
    stems: createStemsHandlers(stems, songs),
    system: createSystemHandlers()
  }
}

/**
 * Registers one ipcMain.handle per API method. `isTrustedSender` rejects calls from any
 * frame that isn't our own UI.
 */
export function registerIpc(
  handlers: IpcHandlers,
  isTrustedSender: (event: IpcMainInvokeEvent) => boolean
): void {
  for (const [ns, methods] of Object.entries(API_METHODS)) {
    for (const method of Object.keys(methods)) {
      const fn = (handlers as Record<string, Record<string, (...args: unknown[]) => unknown>>)[ns][
        method
      ]
      ipcMain.handle(
        channelName(ns, method),
        async (event, ...args): Promise<IpcResult<unknown>> => {
          if (!isTrustedSender(event)) return { ok: false, error: 'Untrusted sender' }
          try {
            return { ok: true, data: await fn(...args) }
          } catch (err) {
            return { ok: false, error: toUserMessage(err, `${ns}.${method}`) }
          }
        }
      )
    }
  }
}

function toUserMessage(err: unknown, where: string): string {
  if (err instanceof ZodError) return err.issues[0]?.message ?? 'ข้อมูลไม่ถูกต้อง'
  if (err instanceof NotFoundError) return err.message
  console.error(`[ipc ${where}]`, err)
  return err instanceof Error ? err.message : 'เกิดข้อผิดพลาด'
}
