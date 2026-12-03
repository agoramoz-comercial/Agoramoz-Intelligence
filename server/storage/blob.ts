import { put, get } from '@vercel/blob'
import type { ObjectStorage } from './storage.js'
import { AppError } from '../http/errors.js'

/** Vercel Blob, PRIVATE store. Keys are server-built; never overwrite; bytes only served through the API. */
export class VercelBlobStorage implements ObjectStorage {
  async put(key: string, bytes: Uint8Array) {
    await put(key, Buffer.from(bytes), { access: 'private', addRandomSuffix: false, allowOverwrite: false,
      contentType: 'application/octet-stream' })
  }
  async get(key: string) {
    const r = await get(key, { access: 'private' })
    if (!r || r.statusCode !== 200 || !r.stream) throw new AppError(404, 'OBJECT_NOT_FOUND', 'Ficheiro não encontrado no armazenamento.')
    return new Uint8Array(await new Response(r.stream).arrayBuffer())
  }
}
