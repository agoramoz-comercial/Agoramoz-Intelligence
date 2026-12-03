import { beforeAll, describe, expect, it } from 'vitest'
import { setup, PDF, PNG, EXE } from './helpers'

let t: Awaited<ReturnType<typeof setup>>
let p: string, eng: string, ro: string, outsider: string, tEng: string, tRO: string, tOut: string
const log = { logDate: '2026-12-03', timezone: 'Africa/Maputo', weather: 'Sol, 31 °C', workers: 42, activities: 'Betonagem da laje L2' }

beforeAll(async () => {
  t = await setup()
  p = (await t.call(t.tokA, 'POST', '/projects', { code: 'OBR-CAMPO', name: 'Obra Campo' })).json.id
  const inv = async (email: string) => (await t.call(t.tokA, 'POST', '/tenant/members', { email, name: email, role: 'MEMBER' })).json.userId
  eng = await inv('eng@c.mz'); ro = await inv('ro@c.mz'); outsider = await inv('out@c.mz')
  await t.call(t.tokA, 'POST', `/projects/${p}/members`, { userId: eng, role: 'CONTRIBUTOR' })
  await t.call(t.tokA, 'POST', `/projects/${p}/members`, { userId: ro, role: 'READ_ONLY' })
  tEng = t.tok(eng, t.A.tenantId); tRO = t.tok(ro, t.A.tenantId); tOut = t.tok(outsider, t.A.tenantId)
})

describe('AGZ-S4 daily log', () => {
  let id: string
  it('creates one log per date with timezone; duplicate date 409; invalid tz 422', async () => {
    const r = await t.call(tEng, 'POST', `/projects/${p}/daily-logs`, log)
    expect([r.status, r.json.status]).toEqual([201, 'DRAFT']); id = r.json.id
    expect((await t.call(tEng, 'POST', `/projects/${p}/daily-logs`, log)).status).toBe(409)
    expect((await t.call(tEng, 'POST', `/projects/${p}/daily-logs`, { ...log, logDate: '2026-12-04', timezone: 'Marte/Base' })).status).toBe(422)
    expect((await t.call(tEng, 'POST', `/projects/${p}/daily-logs`, { ...log, logDate: '2026-12-04', workers: -1 })).status).toBe(422)
  })
  it('edits are audited with previous state; READ_ONLY cannot create or edit', async () => {
    expect((await t.call(tEng, 'PATCH', `/daily-logs/${id}`, { workers: 45, incidents: 'Nenhum' })).status).toBe(200)
    const a = await t.db.query<{ previous_state: { workers: number } }>(`SELECT previous_state FROM audit_events WHERE action='DAILY_LOG_UPDATED' AND entity_id=$1`, [id])
    expect(a.rows[0].previous_state.workers).toBe(42)
    expect((await t.call(tRO, 'POST', `/projects/${p}/daily-logs`, { ...log, logDate: '2026-12-05' })).status).toBe(403)
    expect((await t.call(tRO, 'PATCH', `/daily-logs/${id}`, { workers: 1 })).status).toBe(403)
  })
  it('photos: images only, hash kept, download verifies integrity; exe/pdf rejected', async () => {
    const ok = await t.call(tEng, 'POST', `/daily-logs/${id}/attachments`, t.fd({ caption: 'Laje L2', takenAt: '2026-12-03T10:15:00+02:00' }, 'laje.png', PNG()))
    expect([ok.status, ok.json.kind]).toEqual([201, 'PHOTO'])
    expect((await t.call(tEng, 'POST', `/daily-logs/${id}/attachments`, t.fd({}, 'x.pdf', PDF()))).status).toBe(415)
    expect((await t.call(tEng, 'POST', `/daily-logs/${id}/attachments`, t.fd({}, 'x.png', EXE()))).status).toBe(415)
    const dl = await t.call(tRO, 'GET', `/attachments/${ok.json.id}/download`)
    expect([dl.status, dl.res.headers.get('x-content-sha256')]).toEqual([200, ok.json.sha256])
    await expect(t.db.query(`DELETE FROM attachments WHERE id=$1`, [ok.json.id])).rejects.toThrow(/append-only/)
  })
  it('workflow with segregation of duties: author cannot approve own log; return needs reason; approved is locked', async () => {
    expect((await t.call(tEng, 'POST', `/daily-logs/${id}/transitions`, { action: 'submit' })).json.status).toBe('SUBMITTED')
    expect((await t.call(tEng, 'PATCH', `/daily-logs/${id}`, { workers: 1 })).status).toBe(409)
    expect((await t.call(tEng, 'POST', `/daily-logs/${id}/transitions`, { action: 'approve' })).status).toBe(403)
    expect((await t.call(t.tokA, 'POST', `/daily-logs/${id}/transitions`, { action: 'return' })).status).toBe(422)
    expect((await t.call(t.tokA, 'POST', `/daily-logs/${id}/transitions`, { action: 'return', text: 'Falta mão de obra por empresa' })).json.status).toBe('RETURNED')
    await t.call(tEng, 'PATCH', `/daily-logs/${id}`, { observations: 'Corrigido' })
    await t.call(tEng, 'POST', `/daily-logs/${id}/transitions`, { action: 'submit' })
    expect((await t.call(t.tokA, 'POST', `/daily-logs/${id}/transitions`, { action: 'approve' })).json.status).toBe('APPROVED')
    expect((await t.call(tEng, 'POST', `/daily-logs/${id}/attachments`, t.fd({}, 'late.png', PNG()))).status).toBe(409)
    const g = await t.call(tEng, 'GET', `/daily-logs/${id}`)
    expect([g.json.canEdit, g.json.allowed, g.json.attachments.length]).toEqual([false, [], 1])
  })
  it('PM author cannot approve own log either', async () => {
    const own = (await t.call(t.tokA, 'POST', `/projects/${p}/daily-logs`, { ...log, logDate: '2026-12-06' })).json.id
    await t.call(t.tokA, 'POST', `/daily-logs/${own}/transitions`, { action: 'submit' })
    expect((await t.call(t.tokA, 'GET', `/daily-logs/${own}`)).json.allowed).toEqual([])
    const r = await t.call(t.tokA, 'POST', `/daily-logs/${own}/transitions`, { action: 'approve' })
    expect([r.status, r.json.error.code]).toEqual([403, 'SEGREGATION_OF_DUTIES'])
  })
  it('isolation: other tenant and non-member → 404 on log, list, photo and download', async () => {
    const att = (await t.call(tEng, 'GET', `/daily-logs/${id}`)).json.attachments[0].id
    for (const tk of [t.tokB, tOut]) {
      expect((await t.call(tk, 'GET', `/daily-logs/${id}`)).status).toBe(404)
      expect((await t.call(tk, 'GET', `/projects/${p}/daily-logs`)).status).toBe(404)
      expect((await t.call(tk, 'PATCH', `/daily-logs/${id}`, { workers: 0 })).status).toBe(404)
      expect((await t.call(tk, 'GET', `/attachments/${att}/download`)).status).toBe(404)
    }
  })
})

describe('AGZ-S4 RFI attachments', () => {
  it('attaches PDF to open RFI; locked after close; foreign tenant 404', async () => {
    const r = (await t.call(tEng, 'POST', `/projects/${p}/rfis`, { subject: 'Armadura', question: 'Diâmetro?', assigneeId: t.A.ownerId })).json.id
    const a = await t.call(tEng, 'POST', `/rfis/${r}/attachments`, t.fd({ caption: 'Pormenor' }, 'pormenor.pdf', PDF('p')))
    expect([a.status, a.json.kind]).toEqual([201, 'FILE'])
    expect((await t.call(tRO, 'POST', `/rfis/${r}/attachments`, t.fd({}, 'x.pdf', PDF()))).status).toBe(403)
    expect((await t.call(t.tokB, 'POST', `/rfis/${r}/attachments`, t.fd({}, 'x.pdf', PDF()))).status).toBe(404)
    expect((await t.call(tEng, 'GET', `/rfis/${r}`)).json.attachments).toHaveLength(1)
    const go = (tk: string, action: string, text?: string) => t.call(tk, 'POST', `/rfis/${r}/transitions`, { action, text })
    await go(tEng, 'submit'); await go(t.tokA, 'answer', 'Ø16'); await go(tEng, 'close')
    expect((await t.call(tEng, 'POST', `/rfis/${r}/attachments`, t.fd({}, 'y.pdf', PDF('y')))).status).toBe(409)
  })
})
