import { clipboard, shell } from 'electron'
import type { IpcHandlers } from '@shared/ipc'
import { copyTextSchema, externalUrlSchema } from '@shared/validators'

export function createSystemHandlers(): IpcHandlers['system'] {
  return {
    copyText: (value) => clipboard.writeText(copyTextSchema.parse(value)),
    openExternal: async (url) => {
      await shell.openExternal(externalUrlSchema.parse(url))
    }
  }
}
