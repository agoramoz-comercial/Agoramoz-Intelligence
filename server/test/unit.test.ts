import { describe, expect, it } from 'vitest'
import { detectFile, sanitizeFilename, LocalDiskStorage } from '../storage/storage'
import { sign, verify, assertSecret } from '../auth/token'
import { PDF, PNG, EXE, SECRET } from './helpers'

describe('file validation (magic bytes)', () => {
  it('accepts real PDF/PNG', () => {
    expect(detectFile('planta.pdf', PDF(), 1e6).mime).toBe('application/pdf')
    expect(detectFile('foto.PNG', PNG(), 1e6).mime).toBe('image/png')
  })
  it('rejects executable disguised as pdf', () => expect(() => detectFile('relatorio.pdf', EXE(), 1e6)).toThrow(/não permitido/))
  it('rejects extension/type mismatch', () => expect(() => detectFile('x.png', PDF(), 1e6)).toThrow())
  it('rejects oversize and empty', () => {
    expect(() => detectFile('a.pdf', PDF(), 5)).toThrow(/limite/)
    expect(() => detectFile('a.pdf', new Uint8Array(), 1e6)).toThrow(/vazio/)
  })
  it('strips path traversal from filename', () => expect(sanitizeFilename('../../etc/passwd.pdf')).toBe('passwd.pdf'))
  it('storage refuses keys escaping base dir', async () => {
    await expect(new LocalDiskStorage('/tmp/agz-x').put('../../evil', PDF())).rejects.toThrow(/inválida/)
  })
})

describe('session token', () => {
  const c = { sub: 'u', tid: 't', exp: Math.floor(Date.now() / 1000) + 60 }
  it('round-trips', () => expect(verify(sign(c, SECRET), SECRET).tid).toBe('t'))
  it('rejects tampered tenant', () => {
    const [, mac] = sign(c, SECRET).split('.')
    const forged = Buffer.from(JSON.stringify({ ...c, tid: 'other' })).toString('base64url')
    expect(() => verify(`${forged}.${mac}`, SECRET)).toThrow()
  })
  it('rejects expired', () => expect(() => verify(sign({ ...c, exp: 1 }, SECRET), SECRET)).toThrow())
  it('requires strong secret', () => expect(() => assertSecret('short')).toThrow())
})

describe('migrations', () => {
  it('are tracked and idempotent (safe on every cold start)', async () => {
    const { pgliteDb } = await import('../db/pglite')
    const { migrate } = await import('../db/client')
    const db = await pgliteDb()
    await migrate(db); await migrate(db)
    const { rows } = await db.query<{ id: string }>('SELECT id FROM schema_migrations ORDER BY id')
    expect(rows.map((r) => r.id)).toEqual(['0001_init', '0002_auth', '0003_rfis', '0004_field', '0005_quality', '0006_boq', '0007_costs', '0008_schedule', '0009_membership_revocation'])
  })
})
