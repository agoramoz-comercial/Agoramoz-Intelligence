import { beforeAll, describe, expect, it } from 'vitest'
import { setup, PDF } from './helpers'

let t: Awaited<ReturnType<typeof setup>>
let pA: string, uMulti: string
beforeAll(async () => {
  t = await setup()
  pA = (await t.call(t.tokA, 'POST', '/projects', { code: 'OBR-S2', name: 'Obra S2' })).json.id
  await t.call(t.tokA, 'POST', `/projects/${pA}/documents`, t.fd({ code: 'D-2', title: 'Doc 2' }, 'b.pdf', PDF('b')))
  await t.call(t.tokA, 'POST', `/projects/${pA}/documents`, t.fd({ code: 'D-1', title: 'Doc 1' }, 'a.pdf', PDF('a')))
  uMulti = (await t.call(t.tokA, 'POST', '/tenant/members', { email: 'multi@s2.mz', name: 'Multi', role: 'MEMBER' })).json.userId
  await t.call(t.tokB, 'POST', '/tenant/members', { email: 'multi@s2.mz', name: 'Multi', role: 'TENANT_ADMIN' })
})

describe('AGZ-S2 documents list', () => {
  it('lists documents of a project with current revision, ordered by code', async () => {
    const r = await t.call(t.tokA, 'GET', `/projects/${pA}/documents`)
    expect(r.status).toBe(200)
    expect(r.json.data.map((d: { code: string; current_revision: number }) => [d.code, d.current_revision])).toEqual([['D-1', 1], ['D-2', 1]])
  })
  it('other tenant gets 404; non-member of project gets 404', async () => {
    expect((await t.call(t.tokB, 'GET', `/projects/${pA}/documents`)).status).toBe(404)
    expect((await t.call(t.tok(uMulti, t.A.tenantId), 'GET', `/projects/${pA}/documents`)).status).toBe(404)
  })
})

describe('AGZ-S2 organization switch', () => {
  it('lists only my organizations', async () => {
    const r = await t.call(t.tok(uMulti, t.A.tenantId), 'GET', '/auth/tenants')
    expect(r.json.data.map((x: { id: string }) => x.id).sort()).toEqual([t.A.tenantId, t.B.tenantId].sort())
    expect((await t.call(t.tokA, 'GET', '/auth/tenants')).json.data).toHaveLength(1)
  })
  it('switches to an org I belong to, with role of that org, audited', async () => {
    const r = await t.call(t.tok(uMulti, t.A.tenantId), 'POST', '/auth/switch', { tenantId: t.B.tenantId })
    expect(r.status).toBe(200)
    expect(r.json.tenant).toMatchObject({ id: t.B.tenantId, role: 'TENANT_ADMIN' })
    expect((await t.call(r.json.token, 'GET', '/projects')).status).toBe(200)
    const a = await t.db.query(`SELECT 1 FROM audit_events WHERE action='TENANT_SWITCHED' AND tenant_id=$1`, [t.B.tenantId])
    expect(a.rows.length).toBe(1)
  })
  it('cannot switch into an org I do not belong to', async () => {
    expect((await t.call(t.tokA, 'POST', '/auth/switch', { tenantId: t.B.tenantId })).status).toBe(404)
  })
})
