import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { migrate, type Db } from '../db/client'
import { pgliteDb } from '../db/pglite'
import { LocalDiskStorage } from '../storage/storage'
import { sign } from '../auth/token'
import { createApp } from '../app'
import { createTenantWithOwner } from '../modules/tenancy'

export const SECRET = 'test-secret-'.padEnd(48, 'x')
export const PDF = (s = 'a') => new Uint8Array(Buffer.from(`%PDF-1.7\n${s}\n%%EOF`))
export const PNG = () => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])
export const EXE = () => new Uint8Array(Buffer.from('MZ\x90\x00 fake windows executable'))

export async function setup() {
  const db: Db = await pgliteDb()
  await migrate(db)
  const storage = new LocalDiskStorage(mkdtempSync(join(tmpdir(), 'agz-store-')))
  const app = createApp({ db, storage, secret: SECRET, maxUploadBytes: 1024 * 1024 })
  const A = await createTenantWithOwner(db, { tenantName: 'Construtora A', email: 'owner@a.mz', name: 'Ana' })
  const B = await createTenantWithOwner(db, { tenantName: 'Construtora B', email: 'owner@b.mz', name: 'Bruno' })
  const tok = (sub: string, tid: string) => sign({ sub, tid, exp: Math.floor(Date.now() / 1000) + 3600 }, SECRET)

  const call = async (token: string, method: string, path: string, body?: unknown) => {
    const init: RequestInit = { method, headers: { authorization: `Bearer ${token}` } }
    if (body instanceof FormData) init.body = body
    else if (body !== undefined) { init.body = JSON.stringify(body); (init.headers as Record<string, string>)['content-type'] = 'application/json' }
    const res = await app.request(`/api/v1${path}`, init)
    const ct = res.headers.get('content-type') ?? ''
    return { status: res.status, res, json: ct.includes('json') ? await res.json() : null }
  }
  const fd = (fields: Record<string, string>, name: string, bytes: Uint8Array) => {
    const f = new FormData()
    for (const [k, v] of Object.entries(fields)) f.set(k, v)
    f.set('file', new File([Buffer.from(bytes)], name))
    return f
  }
  return { db, app, A, B, tokA: tok(A.ownerId, A.tenantId), tokB: tok(B.ownerId, B.tenantId), tok, call, fd }
}
