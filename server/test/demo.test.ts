import { beforeAll, describe, expect, it } from 'vitest'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { migrate, type Db } from '../db/client'
import { pgliteDb } from '../db/pglite'
import { LocalDiskStorage } from '../storage/storage'
import { hashPassword } from '../auth/password'
import { createApp } from '../app'
import { createTenantWithOwner } from '../modules/tenancy'
import { sign } from '../auth/token'
import { DEMO_OWNER } from '../modules/demo'

const SECRET = 'test-secret-'.padEnd(48, 'x')
const CRON = 'cron-secret-'.padEnd(40, 'c')
let db: Db, app: ReturnType<typeof createApp>
const reset = (auth?: string) => app.request('/api/v1/internal/demo-reset', { headers: auth ? { authorization: auth } : {} })
const login = async () => (await app.request('/api/v1/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ email: DEMO_OWNER, password: 'Visitante123' }) })).json() as Promise<any>
const get = async (path: string, tok: string) => app.request('/api/v1' + path, { headers: { authorization: 'Bearer ' + tok } })

beforeAll(async () => {
  db = await pgliteDb(); await migrate(db)
  app = createApp({ db, storage: new LocalDiskStorage(mkdtempSync(join(tmpdir(), 'agz-demo-'))), secret: SECRET, cronSecret: CRON })
  await db.query(`INSERT INTO users (email, name, password_hash) VALUES ($1, 'Watchlist', $2)`, [DEMO_OWNER, await hashPassword('Visitante123')])
})

describe('AGZ demo reset', () => {
  it('without the cron secret the endpoint does not exist', async () => {
    expect((await reset()).status).toBe(404)
    expect((await reset('Bearer ' + 'x'.repeat(40))).status).toBe(404)
    expect((await reset('Bearer ' + SECRET)).status).toBe(404)
    const noCron = createApp({ db, storage: new LocalDiskStorage(mkdtempSync(join(tmpdir(), 'agz-demo-'))), secret: SECRET })
    expect((await noCron.request('/api/v1/internal/demo-reset', { headers: { authorization: 'Bearer ' + CRON } })).status).toBe(404)
  })

  it('seeds a fresh demo tenant; next reset moves the visitor and revokes the old tenant (nothing deleted)', async () => {
    const r1 = await (await reset('Bearer ' + CRON)).json() as any
    expect([r1.ok, r1.errors]).toEqual([true, []])
    const s1 = await login()
    expect(s1.tenant.id).toBe(r1.tenantId)
    const p1 = (await (await get('/projects', s1.token)).json() as any).data
    expect(p1.map((p: { code: string }) => p.code).sort()).toEqual(['DEMO-01', 'DEMO-02'])
    const costs = await (await get(`/projects/${p1[0].id}/costs`, s1.token)).json() as any
    expect(costs.original ?? costs.summary ?? costs).toBeTruthy()

    const r2 = await (await reset('Bearer ' + CRON)).json() as any
    expect([r2.ok, r2.revoked]).toEqual([true, 2])
    const s2 = await login()
    expect(s2.tenant.id).toBe(r2.tenantId) // single live membership → no tenant selection needed
    // Old session/tenant is no longer reachable; old data still exists (audit preserved)
    expect((await get('/projects', s1.token)).status).toBe(401)
    expect((await get(`/projects/${p1[0].id}/schedule`, s2.token)).status).toBe(404)
    const kept = await db.query(`SELECT count(*)::int AS n FROM projects WHERE tenant_id = $1`, [r1.tenantId])
    expect(kept.rows[0].n).toBe(2)
    const ev = await db.query(`SELECT count(*)::int AS n FROM audit_events WHERE tenant_id = $1 AND action = 'MEMBERSHIP_REVOKED'`, [r1.tenantId])
    expect(ev.rows[0].n).toBe(2)
  })

  it('never touches other tenants', async () => {
    const X = await createTenantWithOwner(db, { tenantName: 'Construtora Real', email: 'dono@real.mz', name: 'Dono' })
    const tok = sign({ sub: X.ownerId, tid: X.tenantId, exp: Math.floor(Date.now() / 1000) + 600 }, SECRET)
    await reset('Bearer ' + CRON)
    expect((await get('/projects', tok)).status).toBe(200)
    const m = await db.query(`SELECT revoked_at FROM memberships WHERE tenant_id = $1`, [X.tenantId])
    expect(m.rows[0].revoked_at).toBeNull()
  })
})
