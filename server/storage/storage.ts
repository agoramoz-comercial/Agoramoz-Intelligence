import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, resolve, sep } from 'node:path'
import { createHash } from 'node:crypto'
import { AppError } from '../http/errors.js'

export interface ObjectStorage {
  put(key: string, bytes: Uint8Array): Promise<void>
  get(key: string): Promise<Uint8Array>
}

/** Local disk, outside the web root. Keys are server-built (no user input) and confined to baseDir. */
export class LocalDiskStorage implements ObjectStorage {
  private base: string
  constructor(baseDir: string) { this.base = resolve(baseDir) }
  private path(key: string) {
    const p = resolve(this.base, key)
    if (!p.startsWith(this.base + sep)) throw new AppError(400, 'INVALID_STORAGE_KEY', 'Chave inválida.')
    return p
  }
  async put(key: string, bytes: Uint8Array) {
    const p = this.path(key)
    await mkdir(dirname(p), { recursive: true })
    await writeFile(p, bytes, { flag: 'wx', mode: 0o600 }) // never overwrite
  }
  async get(key: string) { return new Uint8Array(await readFile(this.path(key))) }
}

export const sha256 = (b: Uint8Array) => createHash('sha256').update(b).digest('hex')

type Kind = { mime: string; exts: string[] }
const KINDS: { magic: number[]; kind: Kind }[] = [
  { magic: [0x25, 0x50, 0x44, 0x46, 0x2d], kind: { mime: 'application/pdf', exts: ['pdf'] } },
  { magic: [0x89, 0x50, 0x4e, 0x47], kind: { mime: 'image/png', exts: ['png'] } },
  { magic: [0xff, 0xd8, 0xff], kind: { mime: 'image/jpeg', exts: ['jpg', 'jpeg'] } },
  { magic: [0x50, 0x4b, 0x03, 0x04], kind: { mime: 'application/zip', exts: ['xlsx', 'docx'] } },
]
const OOXML: Record<string, string> = {
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
}

export function sanitizeFilename(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? ''
  const clean = base.replace(/[^\p{L}\p{N}._ -]/gu, '_').replace(/^\.+/, '').slice(0, 180)
  if (!clean || !clean.includes('.')) throw new AppError(422, 'INVALID_FILENAME', 'Nome de ficheiro inválido.')
  return clean
}

/** Validates real type by magic bytes; extension must agree. Rejects anything else (executables included). */
export function detectFile(filename: string, bytes: Uint8Array, maxBytes: number): { mime: string; filename: string } {
  if (bytes.length === 0) throw new AppError(422, 'EMPTY_FILE', 'Ficheiro vazio.')
  if (bytes.length > maxBytes)
    throw new AppError(413, 'FILE_TOO_LARGE', 'Ficheiro excede o limite.', { maxBytes })
  const safe = sanitizeFilename(filename)
  const ext = safe.split('.').pop()!.toLowerCase()
  const hit = KINDS.find((k) => k.magic.every((b, i) => bytes[i] === b))
  if (!hit || !hit.kind.exts.includes(ext))
    throw new AppError(415, 'UNSUPPORTED_FILE_TYPE', 'Tipo real do ficheiro não permitido ou não corresponde à extensão.', { extension: ext })
  return { mime: OOXML[ext] ?? hit.kind.mime, filename: safe }
}
