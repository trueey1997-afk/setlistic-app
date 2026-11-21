import { existsSync, readdirSync } from 'fs'
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'fs/promises'
import { join } from 'path'

/**
 * Small file-system helpers for main-process services, so domain services keep their
 * domain logic and IPC handlers never touch the disk directly.
 */

export function pathExists(path: string): boolean {
  return existsSync(path)
}

/** True when every one of `names` exists inside `dir` (sync, no folder scan). */
export function filesExist(dir: string, names: readonly string[]): boolean {
  return names.every((n) => existsSync(join(dir, n)))
}

/** Entry names in `dir`, or [] if it doesn't exist. */
export async function listDir(dir: string): Promise<string[]> {
  return existsSync(dir) ? await readdir(dir) : []
}

/** Entry names in `dir`; throws if it can't be read. */
export function listDirSync(dir: string): string[] {
  return readdirSync(dir)
}

export function readBytes(path: string): Promise<Buffer<ArrayBuffer>> {
  return readFile(path)
}

/** Parsed JSON, or null if the file is missing or not valid JSON. */
export async function readJson(path: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, 'utf8'))
  } catch {
    return null
  }
}

export function writeJson(path: string, value: unknown): Promise<void> {
  return writeFile(path, JSON.stringify(value))
}

export function moveFile(from: string, to: string): Promise<void> {
  return rename(from, to)
}

/** Last-modified time in ms. */
export async function modifiedTime(path: string): Promise<number> {
  return (await stat(path)).mtimeMs
}

/** Deletes a file or folder (recursively); missing is fine. */
export function removePath(path: string): Promise<void> {
  return rm(path, { recursive: true, force: true })
}

/** Leaves `dir` existing and empty. */
export async function resetDir(dir: string): Promise<void> {
  await rm(dir, { recursive: true, force: true })
  await mkdir(dir, { recursive: true })
}
