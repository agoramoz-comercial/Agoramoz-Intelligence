import { beforeAll, describe, expect, it } from 'vitest'
import { setup, PNG } from './helpers'

let t: Awaited<ReturnType<typeof setup>>
let p: string, eng: string, ro: string, pm2: string, tEng: string, tRO: string, tPM2: string
const items = ['Armadura conforme desenho', 'Recobrimento ≥ 30 mm', 'Cofragem limpa']

beforeAll(async () => {
  t = await setup()
  p = (await t.call(t.tokA, 'POST', '/projects', { code: 'OBR-QA', name: 'Obra QA' })).json.id
  const inv = async (email: string) => (await t.call(t.tokA, 'POST', '/tenant/members', { email, name: email, role: 'MEMBER' })).json.userId
  eng = await inv('eng@q.mz'); ro = await inv('ro@q.mz'); pm2 = await inv('pm2@q.mz')
  await t.call(t.tokA, 'POST', `/projects/${p}/members`, { userId: eng, role: 'CONTRIBUTOR' })
  await t.call(t.tokA, 'POST', `/projects/${p}/members`, { userId: ro, role: 'READ_ONLY' })
  await t.call(t.tokA, 'POST', `/projects/${p}/members`, { userId: pm2, role: 'PROJECT_MANAGER' })
  tEng = t.tok(eng, t.A.tenantId); tRO = t.tok(ro, t.A.tenantId); tPM2 = t.tok(pm2, t.A.tenantId)
})

describe('AGZ-S5 inspections', () => {
  it('checklist: FAIL needs note; cannot complete with pending items; failure → FAILED; locked after', async () => {
    const i = await t.call(tEng, 'POST', `/projects/${p}/inspections`, { title: 'Laje L2 antes de betonar', items })
    expect([i.status, i.json.code]).toEqual([201, 'INS-0001'])
    const d = (await t.call(tEng, 'GET', `/inspections/${i.json.id}`)).json
    expect(d.items.map((x: { result: string }) => x.result)).toEqual(['PENDING', 'PENDING', 'PENDING'])
    const rec = (k: number, result: string, note?: string) => t.call(tEng, 'PATCH', `/inspections/${i.json.id}/items/${d.items[k].id}`, { result, note })
    expect((await rec(0, 'PASS')).status).toBe(200)
    expect((await rec(1, 'FAIL')).status).toBe(422)
    expect((await rec(1, 'FAIL', 'Recobrimento 20 mm no eixo C')).status).toBe(200)
    expect((await t.call(tEng, 'POST', `/inspections/${i.json.id}/complete`)).status).toBe(422)
    await rec(2, 'NA')
    expect((await t.call(tEng, 'POST', `/inspections/${i.json.id}/attachments`, t.fd({ caption: 'Eixo C' }, 'c.png', PNG()))).status).toBe(201)
    expect((await t.call(tEng, 'POST', `/inspections/${i.json.id}/complete`)).json.status).toBe('FAILED')
    expect((await rec(0, 'FAIL', 'x')).status).toBe(409)
    expect((await t.call(tEng, 'GET', `/inspections/${i.json.id}`)).json.canRaiseNcr).toBe(true)
  })
  it('hold point: creator cannot release (even PM); another PM can; READ_ONLY cannot record', async () => {
    const i = (await t.call(t.tokA, 'POST', `/projects/${p}/inspections`, { title: 'Hold point: betonagem', holdPoint: true, items: ['Liberação de betonagem'] })).json
    const it0 = (await t.call(t.tokA, 'GET', `/inspections/${i.id}`)).json.items[0].id
    expect((await t.call(tRO, 'PATCH', `/inspections/${i.id}/items/${it0}`, { result: 'PASS' })).status).toBe(403)
    await t.call(tEng, 'PATCH', `/inspections/${i.id}/items/${it0}`, { result: 'PASS' })
    expect((await t.call(t.tokA, 'GET', `/inspections/${i.id}`)).json.canComplete).toBe(false)
    const own = await t.call(t.tokA, 'POST', `/inspections/${i.id}/complete`)
    expect([own.status, own.json.error.code]).toEqual([403, 'SEGREGATION_OF_DUTIES'])
    expect((await t.call(tEng, 'POST', `/inspections/${i.id}/complete`)).status).toBe(403)
    expect((await t.call(tPM2, 'POST', `/inspections/${i.id}/complete`)).json.status).toBe('PASSED')
  })
})

describe('AGZ-S5 NCR', () => {
  let insp: string, id: string
  const go = (tk: string, action: string, text?: string) => t.call(tk, 'POST', `/ncrs/${id}/transitions`, { action, text })
  it('opens linked to inspection; full lifecycle requires texts, evidence and independent validation', async () => {
    insp = (await t.call(tEng, 'GET', `/projects/${p}/inspections`)).json.data.find((x: { status: string }) => x.status === 'FAILED').id
    const n = await t.call(tEng, 'POST', `/projects/${p}/ncrs`, { title: 'Recobrimento insuficiente', description: '20 mm em vez de 30 mm', severity: 'MAJOR', inspectionId: insp, assigneeId: eng })
    expect([n.status, n.json.code, n.json.status]).toEqual([201, 'NCR-0001', 'OPEN']); id = n.json.id
    expect((await go(tEng, 'contain')).status).toBe(422)
    expect((await go(tEng, 'contain', 'Betonagem suspensa no eixo C')).json.status).toBe('CONTAINED')
    expect((await go(tEng, 'analyse')).status).toBe(422)
    expect((await go(tEng, 'analyse', 'Espaçadores de 20 mm usados por engano')).json.status).toBe('ROOT_CAUSE_REVIEW')
    expect((await go(tEng, 'plan', 'Substituir espaçadores por 30 mm e re-inspecionar')).json.status).toBe('CORRECTIVE_ACTION_PENDING')
    const r = await go(tEng, 'ready')
    expect([r.status, r.json.error.code]).toEqual([422, 'EVIDENCE_REQUIRED'])
    expect((await t.call(tEng, 'POST', `/ncrs/${id}/attachments`, t.fd({ caption: 'Espaçadores 30 mm' }, 'fix.png', PNG()))).status).toBe(201)
    expect((await go(tEng, 'ready')).json.status).toBe('READY_FOR_REINSPECTION')
    expect((await go(tEng, 'close')).status).toBe(403)
    expect((await go(t.tokA, 'reinspect_fail', 'Faltam espaçadores no canto')).json.status).toBe('CORRECTIVE_ACTION_PENDING')
    await go(tEng, 'ready')
    expect((await go(t.tokA, 'close')).json.status).toBe('CLOSED')
    const d = (await t.call(tEng, 'GET', `/ncrs/${id}`)).json
    expect([d.root_cause, d.corrective_action, d.inspection_code, d.allowed, d.canAddEvidence]).toEqual(
      ['Espaçadores de 20 mm usados por engano', 'Substituir espaçadores por 30 mm e re-inspecionar', 'INS-0001', [], false])
    expect((await t.call(tEng, 'POST', `/ncrs/${id}/attachments`, t.fd({}, 'late.png', PNG()))).status).toBe(409)
    const ev = await t.db.query<{ action: string }>(`SELECT action FROM audit_events WHERE entity_id = $1 AND action LIKE 'NCR_%' ORDER BY created_at, action`, [id])
    expect(ev.rows.map((x) => x.action).sort()).toEqual(['NCR_ANALYSE', 'NCR_CLOSE', 'NCR_CONTAIN', 'NCR_OPENED', 'NCR_PLAN', 'NCR_READY', 'NCR_READY', 'NCR_REINSPECT_FAIL'])
  })
  it('author of NCR (PM) cannot validate own closure; reject needs reason and PM', async () => {
    const own = (await t.call(t.tokA, 'POST', `/projects/${p}/ncrs`, { title: 'Fissura', description: 'Fissura na viga V3', severity: 'MINOR' })).json.id
    const g = (a: string, tk = t.tokA, x?: string) => t.call(tk, 'POST', `/ncrs/${own}/transitions`, { action: a, text: x })
    await g('contain', t.tokA, 'Escorada'); await g('analyse', t.tokA, 'Retração'); await g('plan', t.tokA, 'Selagem')
    await t.call(t.tokA, 'POST', `/ncrs/${own}/attachments`, t.fd({}, 'f.png', PNG())); await g('ready')
    expect((await t.call(t.tokA, 'GET', `/ncrs/${own}`)).json.allowed).not.toContain('close')
    expect((await g('close')).json.error.code).toBe('SEGREGATION_OF_DUTIES')
    expect((await g('close', tPM2)).json.status).toBe('CLOSED')
    const x = (await t.call(tEng, 'POST', `/projects/${p}/ncrs`, { title: 'Duplicada', description: 'Igual à NCR-0001', severity: 'MINOR' })).json.id
    expect((await t.call(tEng, 'POST', `/ncrs/${x}/transitions`, { action: 'reject', text: 'dup' })).status).toBe(403)
    expect((await t.call(t.tokA, 'POST', `/ncrs/${x}/transitions`, { action: 'reject' })).status).toBe(422)
    expect((await t.call(t.tokA, 'POST', `/ncrs/${x}/transitions`, { action: 'reject', text: 'Duplicada' })).json.status).toBe('REJECTED')
  })
  it('isolation and validation: cross-tenant/non-member 404; foreign inspection/assignee 422; READ_ONLY 403', async () => {
    const out = (await t.call(t.tokA, 'POST', '/tenant/members', { email: 'out@q.mz', name: 'Out', role: 'MEMBER' })).json.userId
    for (const tk of [t.tokB, t.tok(out, t.A.tenantId)]) {
      expect((await t.call(tk, 'GET', `/ncrs/${id}`)).status).toBe(404)
      expect((await t.call(tk, 'GET', `/inspections/${insp}`)).status).toBe(404)
      expect((await t.call(tk, 'GET', `/projects/${p}/ncrs`)).status).toBe(404)
      expect((await t.call(tk, 'POST', `/ncrs/${id}/transitions`, { action: 'reject', text: 'x' })).status).toBe(404)
    }
    const cB = await t.call(t.tokB, 'POST', '/projects', { code: 'OBR-B', name: 'Obra B' })
    expect(cB.status, JSON.stringify(cB.json)).toBe(201)
    const pB = cB.json.id
    const rB = await t.call(t.tokB, 'POST', `/projects/${pB}/inspections`, { title: 'Insp B', items: ['x x'] })
    expect([pB, rB.status]).toEqual([expect.any(String), 201])
    const iB = rB.json.id
    expect((await t.call(tEng, 'POST', `/projects/${p}/ncrs`, { title: 'X x x', description: 'y y y', severity: 'MINOR', inspectionId: iB })).status).toBe(422)
    expect((await t.call(tEng, 'POST', `/projects/${p}/ncrs`, { title: 'X x x', description: 'y y y', severity: 'MINOR', assigneeId: ro })).status).toBe(422)
    expect((await t.call(tRO, 'POST', `/projects/${p}/ncrs`, { title: 'X x x', description: 'y y y', severity: 'MINOR' })).status).toBe(403)
    expect((await t.call(tRO, 'POST', `/projects/${p}/inspections`, { title: 'X x x', items: ['a a'] })).status).toBe(403)
  })
})
