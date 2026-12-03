import { beforeAll, describe, expect, it } from 'vitest'
import { setup } from './helpers'

let t: Awaited<ReturnType<typeof setup>>
let p: string, ro: string, eng: string, outsider: string
let tRO: string, tEng: string, tOut: string
const rfi = { subject: 'Cota da laje L2', question: 'Qual a cota final da laje no eixo C?', discipline: 'Estruturas', dueAt: '2026-12-10T17:00:00+02:00', impactSchedule: true }

beforeAll(async () => {
  t = await setup()
  p = (await t.call(t.tokA, 'POST', '/projects', { code: 'OBR-RFI', name: 'Obra RFI' })).json.id
  const inv = async (email: string) => (await t.call(t.tokA, 'POST', '/tenant/members', { email, name: email, role: 'MEMBER' })).json.userId
  ro = await inv('ro@a.mz'); eng = await inv('eng@a.mz'); outsider = await inv('out@a.mz')
  await t.call(t.tokA, 'POST', `/projects/${p}/members`, { userId: ro, role: 'READ_ONLY' })
  await t.call(t.tokA, 'POST', `/projects/${p}/members`, { userId: eng, role: 'CONTRIBUTOR' })
  tRO = t.tok(ro, t.A.tenantId); tEng = t.tok(eng, t.A.tenantId); tOut = t.tok(outsider, t.A.tenantId)
})

describe('AGZ-S3 RFIs', () => {
  it('creates sequential RFI codes in DRAFT, audited', async () => {
    const a = await t.call(tEng, 'POST', `/projects/${p}/rfis`, { ...rfi, assigneeId: t.A.ownerId })
    const b = await t.call(tEng, 'POST', `/projects/${p}/rfis`, rfi)
    expect([a.status, a.json.code, a.json.status, b.json.code]).toEqual([201, 'RFI-0001', 'DRAFT', 'RFI-0002'])
    const ev = await t.db.query(`SELECT 1 FROM audit_events WHERE action='RFI_CREATED' AND tenant_id=$1`, [t.A.tenantId])
    expect(ev.rows.length).toBe(2)
  })
  it('full lifecycle: submit → acknowledge → answer (official, append-only) → review → reopen → answer → close', async () => {
    const id = (await t.call(tEng, 'POST', `/projects/${p}/rfis`, { ...rfi, assigneeId: t.A.ownerId })).json.id
    const go = (tk: string, action: string, text?: string) => t.call(tk, 'POST', `/rfis/${id}/transitions`, { action, text })
    expect((await go(tEng, 'submit')).json.status).toBe('OPEN')
    expect((await go(t.tokA, 'acknowledge')).json.status).toBe('ANSWER_PENDING')
    expect((await go(t.tokA, 'answer')).status).toBe(422)
    expect((await go(t.tokA, 'answer', 'Cota +6.30 m')).json.status).toBe('ANSWERED')
    expect((await go(tEng, 'review')).json.status).toBe('UNDER_REVIEW')
    expect((await go(tEng, 'reopen')).status).toBe(422)
    expect((await go(tEng, 'reopen', 'Falta referência ao desenho')).json.status).toBe('ANSWER_PENDING')
    await go(t.tokA, 'answer', 'Cota +6.30 m conforme DES-EST-012 rev 3')
    expect((await go(tEng, 'close')).json.status).toBe('CLOSED')
    expect((await go(tEng, 'close')).status).toBe(409)
    const d = await t.call(tEng, 'GET', `/rfis/${id}`)
    expect(d.json.responses.map((r: { official: boolean }) => r.official)).toEqual([true, true])
    expect(d.json.allowed).toEqual([])
    await expect(t.db.query(`UPDATE rfi_responses SET body='x' WHERE rfi_id=$1`, [id])).rejects.toThrow(/append-only/)
  })
  it('permissions: READ_ONLY cannot create or act; author cannot answer; only PM voids', async () => {
    expect((await t.call(tRO, 'POST', `/projects/${p}/rfis`, rfi)).status).toBe(403)
    const id = (await t.call(tEng, 'POST', `/projects/${p}/rfis`, rfi)).json.id
    expect((await t.call(tRO, 'POST', `/rfis/${id}/transitions`, { action: 'submit' })).status).toBe(403)
    await t.call(tEng, 'POST', `/rfis/${id}/transitions`, { action: 'submit' })
    expect((await t.call(tEng, 'POST', `/rfis/${id}/transitions`, { action: 'answer', text: 'eu' })).status).toBe(403)
    expect((await t.call(tEng, 'POST', `/rfis/${id}/transitions`, { action: 'void', text: 'dup' })).status).toBe(403)
    expect((await t.call(t.tokA, 'POST', `/rfis/${id}/transitions`, { action: 'void', text: 'Duplicado' })).json.status).toBe('VOID')
  })
  it('isolation: other tenant and non-member get 404; cannot assign foreign/non-project user', async () => {
    const id = (await t.call(tEng, 'POST', `/projects/${p}/rfis`, rfi)).json.id
    for (const tk of [t.tokB, tOut]) {
      expect((await t.call(tk, 'GET', `/rfis/${id}`)).status).toBe(404)
      expect((await t.call(tk, 'GET', `/projects/${p}/rfis`)).status).toBe(404)
      expect((await t.call(tk, 'POST', `/rfis/${id}/transitions`, { action: 'submit' })).status).toBe(404)
    }
    expect((await t.call(t.tokB, 'POST', `/projects/${p}/rfis`, rfi)).status).toBe(404)
    expect((await t.call(tEng, 'POST', `/projects/${p}/rfis`, { ...rfi, assigneeId: t.B.ownerId })).status).toBe(422)
    expect((await t.call(tEng, 'POST', `/projects/${p}/rfis`, { ...rfi, assigneeId: outsider })).status).toBe(422)
  })
  it('rejects dates without timezone and lists with names', async () => {
    expect((await t.call(tEng, 'POST', `/projects/${p}/rfis`, { ...rfi, dueAt: '2026-12-10T17:00:00' })).status).toBe(422)
    const l = await t.call(tRO, 'GET', `/projects/${p}/rfis`)
    expect(l.status).toBe(200)
    expect(l.json.data[0]).toMatchObject({ created_by_name: 'eng@a.mz' })
    expect((await t.call(tRO, 'GET', `/projects/${p}/members`)).json.data.length).toBeGreaterThan(1)
  })
})
