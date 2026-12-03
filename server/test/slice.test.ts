import { beforeAll, describe, expect, it } from 'vitest'
import { setup, PDF, EXE } from './helpers'

let t: Awaited<ReturnType<typeof setup>>
let projectA: string, docA: string, userC: string, userR: string

beforeAll(async () => { t = await setup() })

describe('E2E vertical slice: tenant → user → project → document → version → audit', () => {
  it('owner creates project', async () => {
    const r = await t.call(t.tokA, 'POST', '/projects', { code: 'obr-001', name: 'Edifício Maputo' })
    expect(r.status).toBe(201)
    expect(r.json.code).toBe('OBR-001')
    projectA = r.json.id
  })
  it('owner invites a contributor and a read-only user and adds them to the project', async () => {
    userC = (await t.call(t.tokA, 'POST', '/tenant/members', { email: 'c@a.mz', name: 'Carla', role: 'MEMBER' })).json.userId
    userR = (await t.call(t.tokA, 'POST', '/tenant/members', { email: 'r@a.mz', name: 'Rui', role: 'MEMBER' })).json.userId
    expect((await t.call(t.tokA, 'POST', `/projects/${projectA}/members`, { userId: userC, role: 'CONTRIBUTOR' })).status).toBe(201)
    expect((await t.call(t.tokA, 'POST', `/projects/${projectA}/members`, { userId: userR, role: 'READ_ONLY' })).status).toBe(201)
  })
  it('contributor uploads a document (revision 1, CURRENT)', async () => {
    const r = await t.call(t.tok(userC, t.A.tenantId), 'POST', `/projects/${projectA}/documents`,
      t.fd({ code: 'DES-ARQ-001', title: 'Planta piso 1' }, 'planta.pdf', PDF('r1')))
    expect(r.status).toBe(201)
    expect(r.json.currentRevision).toBe(1)
    docA = r.json.id
  })
  it('owner publishes revision 2; revision 1 is SUPERSEDED and preserved', async () => {
    const r = await t.call(t.tokA, 'POST', `/documents/${docA}/versions`, t.fd({ reason: 'Correção de cotas' }, 'planta-r2.pdf', PDF('r2')))
    expect(r.status).toBe(201)
    const d = (await t.call(t.tokA, 'GET', `/documents/${docA}`)).json
    expect(d.versions.map((v: { revision: number; status: string }) => [v.revision, v.status]))
      .toEqual([[2, 'CURRENT'], [1, 'SUPERSEDED']])
  })
  it('read-only member downloads old revision with intact bytes', async () => {
    const r = await t.call(t.tok(userR, t.A.tenantId), 'GET', `/documents/${docA}/versions/1/download`)
    expect(r.status).toBe(200)
    expect(Buffer.from(await r.res.arrayBuffer()).toString()).toContain('r1')
    expect(r.res.headers.get('x-content-type-options')).toBe('nosniff')
  })
  it('audit trail records every material action with correlation id', async () => {
    const r = await t.call(t.tokA, 'GET', `/audit?projectId=${projectA}`)
    const actions = r.json.data.map((e: { action: string }) => e.action)
    for (const a of ['PROJECT_CREATED', 'PROJECT_MEMBER_ADDED', 'DOCUMENT_UPLOADED', 'DOCUMENT_VERSION_PUBLISHED', 'DOCUMENT_DOWNLOADED'])
      expect(actions).toContain(a)
    expect(r.json.data.every((e: { correlation_id: string }) => !!e.correlation_id)).toBe(true)
  })
})

describe('Adversarial (§28)', () => {
  it('tenant B cannot read tenant A project/document/download (IDOR → 404)', async () => {
    expect((await t.call(t.tokB, 'GET', `/documents/${docA}`)).status).toBe(404)
    expect((await t.call(t.tokB, 'GET', `/documents/${docA}/versions/1/download`)).status).toBe(404)
    expect((await t.call(t.tokB, 'POST', `/projects/${projectA}/members`, { userId: t.B.ownerId, role: 'READ_ONLY' })).status).toBe(404)
    expect((await t.call(t.tokB, 'GET', '/projects')).json.data).toEqual([])
  })
  it('forged tenant_id in payload is ignored', async () => {
    const r = await t.call(t.tokB, 'POST', '/projects', { code: 'OBR-B1', name: 'Projeto B', tenant_id: t.A.tenantId })
    expect(r.status).toBe(201)
    const { rows } = await t.db.query<{ tenant_id: string }>(`SELECT tenant_id FROM projects WHERE id=$1`, [r.json.id])
    expect(rows[0].tenant_id).toBe(t.B.tenantId)
  })
  it('token signed for tenant A by a user not in tenant A is rejected', async () => {
    expect((await t.call(t.tok(t.B.ownerId, t.A.tenantId), 'GET', '/projects')).status).toBe(401)
  })
  it('missing / garbage token → 401', async () => {
    expect((await t.call('nope', 'GET', '/projects')).status).toBe(401)
  })
  it('executable disguised as PDF is rejected (415)', async () => {
    const r = await t.call(t.tokA, 'POST', `/projects/${projectA}/documents`, t.fd({ code: 'X-1', title: 'Malicioso' }, 'rel.pdf', EXE()))
    expect(r.status).toBe(415)
    expect(r.json.error.correlationId).toBeTruthy()
  })
  it('contributor cannot publish a version; read-only cannot upload', async () => {
    expect((await t.call(t.tok(userC, t.A.tenantId), 'POST', `/documents/${docA}/versions`,
      t.fd({ reason: 'tentativa' }, 'p.pdf', PDF('x')))).status).toBe(403)
    expect((await t.call(t.tok(userR, t.A.tenantId), 'POST', `/projects/${projectA}/documents`,
      t.fd({ code: 'DES-2', title: 'Outro' }, 'p.pdf', PDF('y')))).status).toBe(403)
  })
  it('plain member cannot create projects nor read tenant audit', async () => {
    expect((await t.call(t.tok(userC, t.A.tenantId), 'POST', '/projects', { code: 'OBR-9', name: 'Nope' })).status).toBe(403)
    expect((await t.call(t.tok(userC, t.A.tenantId), 'GET', '/audit')).status).toBe(403)
  })
  it('cannot add a user from another tenant to a project', async () => {
    const r = await t.call(t.tokA, 'POST', `/projects/${projectA}/members`, { userId: t.B.ownerId, role: 'READ_ONLY' })
    expect(r.status).toBe(422)
  })
  it('identical re-upload does not create a duplicate revision', async () => {
    expect((await t.call(t.tokA, 'POST', `/documents/${docA}/versions`, t.fd({ reason: 'repetido' }, 'p.pdf', PDF('r2')))).status).toBe(409)
  })
  it('audit_events is append-only (UPDATE/DELETE blocked)', async () => {
    await expect(t.db.query(`UPDATE audit_events SET action='X'`)).rejects.toThrow(/append-only/)
    await expect(t.db.query(`DELETE FROM audit_events`)).rejects.toThrow(/append-only/)
  })
  it('database forbids two CURRENT versions for one document', async () => {
    await expect(t.db.query(`UPDATE document_versions SET status='CURRENT' WHERE document_id=$1`, [docA])).rejects.toThrow()
  })
  it('validation errors are structured, no stack traces', async () => {
    const r = await t.call(t.tokA, 'POST', '/projects', { code: '!!', name: '' })
    expect(r.status).toBe(422)
    expect(r.json.error.code).toBe('VALIDATION_FAILED')
    expect(JSON.stringify(r.json)).not.toMatch(/at .*\.ts/)
  })
})
