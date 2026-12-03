import { beforeAll, describe, expect, it } from 'vitest'
import { setup } from './helpers'

let t: Awaited<ReturnType<typeof setup>>
let p: string, eng: string, ro: string, pm2: string, tEng: string, tRO: string, tPM2: string
let v1: string, items: Record<string, string>

beforeAll(async () => {
  t = await setup()
  p = (await t.call(t.tokA, 'POST', '/projects', { code: 'OBR-BQ', name: 'Obra BoQ' })).json.id
  const inv = async (email: string) => (await t.call(t.tokA, 'POST', '/tenant/members', { email, name: email, role: 'MEMBER' })).json.userId
  eng = await inv('eng@b.mz'); ro = await inv('ro@b.mz'); pm2 = await inv('pm2@b.mz')
  await t.call(t.tokA, 'POST', `/projects/${p}/members`, { userId: eng, role: 'CONTRIBUTOR' })
  await t.call(t.tokA, 'POST', `/projects/${p}/members`, { userId: ro, role: 'READ_ONLY' })
  await t.call(t.tokA, 'POST', `/projects/${p}/members`, { userId: pm2, role: 'PROJECT_MANAGER' })
  tEng = t.tok(eng, t.A.tenantId); tRO = t.tok(ro, t.A.tenantId); tPM2 = t.tok(pm2, t.A.tenantId)
})

describe('AGZ-S6 BoQ', () => {
  it('draft with exact decimal money; approval needs another PM; one CURRENT', async () => {
    expect((await t.call(tEng, 'POST', `/projects/${p}/boq`, {})).json.error.code).toBe('CURRENCY_REQUIRED')
    const v = await t.call(tEng, 'POST', `/projects/${p}/boq`, { currency: 'MZN' })
    expect([v.status, v.json.version_no, v.json.status]).toEqual([201, 1, 'DRAFT']); v1 = v.json.id
    expect((await t.call(tEng, 'POST', `/projects/${p}/boq`, { currency: 'MZN' })).status).toBe(409)
    const add = (code: string, chapter: string, quantity: string, unitPrice: string, unit = 'm3') =>
      t.call(tEng, 'POST', `/boq/${v1}/items`, { chapter, code, description: `Item ${code}`, unit, quantity, unitPrice })
    // 0.1 + 0.2 class of float errors must not appear: 3 × 0.1 = 0.30 exactly; 1234.5678 × 3.3333 = 4115.18484774 → 4115.18
    const a = await add('1.1', '1 Fundações', '3', '0.1')
    expect([a.status, a.json.amount]).toEqual([201, '0.30'])
    expect((await add('1.2', '1 Fundações', '1234.5678', '3.3333')).json.amount).toBe('4115.18')
    expect((await add('2.1', '2 Estrutura', '100', '2500.50')).json.amount).toBe('250050.00')
    expect((await add('2.1', '2 Estrutura', '1', '1')).status).toBe(409)
    expect((await add('9.9', 'X', '1.5', '0.1e2')).status).toBe(422) // no exponent / float syntax
    expect((await add('9.9', 'X', '-1', '1')).status).toBe(422)
    expect((await add('9.9', 'X', '1.12345', '1')).status).toBe(422)
    expect((await t.call(tRO, 'POST', `/boq/${v1}/items`, { chapter: 'X', code: 'Z', description: 'zz', unit: 'm', quantity: '1', unitPrice: '1' })).status).toBe(403)
    const d = (await t.call(tEng, 'GET', `/boq/${v1}`)).json
    expect([d.total, d.currency, d.budget.taxes, d.budget.total, d.canEdit, d.canApprove]).toEqual(['254165.48', 'MZN', 'NÃO DISPONÍVEL', 'NÃO DISPONÍVEL', true, false])
    expect(d.chapters).toEqual([{ chapter: '1 Fundações', subtotal: '4115.48' }, { chapter: '2 Estrutura', subtotal: '250050.00' }])
    items = Object.fromEntries(d.items.map((x: { code: string; id: string }) => [x.code, x.id]))
    expect((await t.call(tEng, 'POST', `/boq/${v1}/approve`)).status).toBe(403)
    expect((await t.call(t.tokA, 'GET', `/boq/${v1}`)).json.canApprove).toBe(true)
    expect((await t.call(t.tokA, 'POST', `/boq/${v1}/approve`)).json.status).toBe('CURRENT')
    expect((await t.call(tEng, 'PATCH', `/boq/${v1}/items/${items['1.1']}`, { quantity: '9' })).json.error.code).toBe('BOQ_LOCKED')
  })
  it('author PM cannot approve own revision; new revision copies items, keeps currency, supersedes old', async () => {
    expect((await t.call(t.tokA, 'POST', `/projects/${p}/boq`, { currency: 'USD' })).json.error.code).toBe('CURRENCY_MISMATCH')
    const v2 = (await t.call(t.tokA, 'POST', `/projects/${p}/boq`, { notes: 'Rev 2' })).json.id
    const d = (await t.call(t.tokA, 'GET', `/boq/${v2}`)).json
    expect([d.version_no, d.currency, d.items.length, d.total]).toEqual([2, 'MZN', 3, '254165.48'])
    const i11 = d.items.find((x: { code: string }) => x.code === '1.1').id
    expect((await t.call(t.tokA, 'PATCH', `/boq/${v2}/items/${i11}`, { quantity: '4' })).json.amount).toBe('0.40')
    const own = await t.call(t.tokA, 'POST', `/boq/${v2}/approve`)
    expect([own.status, own.json.error.code]).toEqual([403, 'SEGREGATION_OF_DUTIES'])
    expect((await t.call(tPM2, 'POST', `/boq/${v2}/approve`)).json.superseded).toBe(v1)
    const list = (await t.call(tRO, 'GET', `/projects/${p}/boq`)).json.data
    expect(list.map((x: { status: string }) => x.status)).toEqual(['CURRENT', 'SUPERSEDED'])
    expect((await t.call(tRO, 'GET', `/boq/${v1}`)).json.items[0].quantity).toBe('3.0000') // old revision untouched
  })
})

describe('AGZ-S6 measurements', () => {
  let m1: string, cur: Record<string, string>
  it('sheet: previous/period/cumulative/balance; blocks cumulative > contracted; retention only when configured', async () => {
    const cv = (await t.call(tEng, 'GET', `/projects/${p}/boq`)).json.data[0].id
    cur = Object.fromEntries((await t.call(tEng, 'GET', `/boq/${cv}`)).json.items.map((x: { code: string; id: string }) => [x.code, x.id]))
    expect((await t.call(tEng, 'POST', `/projects/${p}/measurements`, { periodStart: '2026-11-01', periodEnd: '2026-10-01', timezone: 'Africa/Maputo' })).status).toBe(422)
    expect((await t.call(tEng, 'POST', `/projects/${p}/measurements`, { periodStart: '2026-11-01', periodEnd: '2026-11-30', timezone: 'Mars/X' })).status).toBe(422)
    const m = await t.call(tEng, 'POST', `/projects/${p}/measurements`, { periodStart: '2026-11-01', periodEnd: '2026-11-30', timezone: 'Africa/Maputo' })
    expect([m.status, m.json.code]).toEqual([201, 'MED-0001']); m1 = m.json.id
    expect((await t.call(tEng, 'POST', `/projects/${p}/measurements`, { periodStart: '2026-12-01', periodEnd: '2026-12-31', timezone: 'Africa/Maputo' })).status).toBe(409)
    const line = (tk: string, code: string, quantity: string) => t.call(tk, 'PUT', `/measurements/${m1}/lines/${cur[code]}`, { quantity })
    expect((await line(tEng, '2.1', '100.0001')).json.error.code).toBe('CUMULATIVE_EXCEEDS_CONTRACT')
    expect((await line(tRO, '2.1', '1')).status).toBe(403)
    expect((await t.call(tEng, 'PUT', `/measurements/${m1}/lines/${items['2.1']}`, { quantity: '1' })).status).toBe(404) // item of superseded revision
    expect((await line(tEng, '2.1', '40.5')).status).toBe(200)
    const s = (await line(tEng, '1.2', '0.3333')).json
    expect(s.totals).toMatchObject({ currency: 'MZN', gross: '101271.36', retention: 'NÃO DISPONÍVEL', taxes: 'NÃO DISPONÍVEL', netBeforeTaxes: 'NÃO DISPONÍVEL' })
    const r21 = s.rows.find((x: { code: string }) => x.code === '2.1')
    expect([r21.contracted, r21.previous, r21.period, r21.cumulative, r21.balance, r21.amount]).toEqual(['100.0000', '0.0000', '40.5000', '40.5000', '59.5000', '101270.25'])
  })
  it('measurer cannot approve (SoD); return needs reason; approved feeds next period previous', async () => {
    const go = (tk: string, action: string, reason?: string) => t.call(tk, 'POST', `/measurements/${m1}/transitions`, { action, reason })
    expect((await go(tEng, 'approve')).status).toBe(409)
    expect((await go(tEng, 'submit')).json.status).toBe('SUBMITTED')
    expect((await t.call(tEng, 'PUT', `/measurements/${m1}/lines/${cur['1.1']}`, { quantity: '1' })).status).toBe(409)
    expect((await go(tEng, 'approve')).status).toBe(403)
    expect((await t.call(tEng, 'GET', `/measurements/${m1}`)).json.allowed).toEqual([])
    expect((await go(t.tokA, 'return')).status).toBe(422)
    expect((await go(t.tokA, 'return', 'Falta auto de medição assinado')).json.status).toBe('RETURNED')
    await go(tEng, 'submit')
    expect((await go(t.tokA, 'approve')).json.status).toBe('APPROVED')
    // next period: previous = 40.5; cannot exceed remaining 59.5; overlapping period refused; retention configured
    expect((await t.call(tEng, 'POST', `/projects/${p}/measurements`, { periodStart: '2026-11-30', periodEnd: '2026-12-31', timezone: 'Africa/Maputo' })).json.error.code).toBe('PERIOD_OVERLAP')
    const m2 = (await t.call(tPM2, 'POST', `/projects/${p}/measurements`, { periodStart: '2026-12-01', periodEnd: '2026-12-31', timezone: 'Africa/Maputo', retentionPct: '5' })).json
    expect(m2.code).toBe('MED-0002')
    expect((await t.call(tPM2, 'PUT', `/measurements/${m2.id}/lines/${cur['2.1']}`, { quantity: '59.5001' })).json.error.code).toBe('CUMULATIVE_EXCEEDS_CONTRACT')
    const s = (await t.call(tPM2, 'PUT', `/measurements/${m2.id}/lines/${cur['2.1']}`, { quantity: '59.5' })).json
    const r = s.rows.find((x: { code: string }) => x.code === '2.1')
    expect([r.previous, r.cumulative, r.balance]).toEqual(['40.5000', '100.0000', '0.0000'])
    expect([s.totals.gross, s.totals.retention, s.totals.netBeforeTaxes]).toEqual(['148779.75', '7438.99', '141340.76'])
    // own PM measurement: PM cannot approve it either
    await t.call(tPM2, 'POST', `/measurements/${m2.id}/transitions`, { action: 'submit' })
    expect((await t.call(tPM2, 'POST', `/measurements/${m2.id}/transitions`, { action: 'approve' })).json.error.code).toBe('SEGREGATION_OF_DUTIES')
    // BoQ revision cannot be approved while a measurement is open, nor reduce below measured
    const v3 = (await t.call(tEng, 'POST', `/projects/${p}/boq`, {})).json.id
    expect((await t.call(t.tokA, 'POST', `/boq/${v3}/approve`)).json.error.code).toBe('MEASUREMENT_OPEN')
    expect((await t.call(t.tokA, 'POST', `/measurements/${m2.id}/transitions`, { action: 'approve' })).json.status).toBe('APPROVED')
    const i21 = (await t.call(tEng, 'GET', `/boq/${v3}`)).json.items.find((x: { code: string }) => x.code === '2.1').id
    await t.call(tEng, 'PATCH', `/boq/${v3}/items/${i21}`, { quantity: '99' })
    expect((await t.call(t.tokA, 'POST', `/boq/${v3}/approve`)).json.error.code).toBe('BELOW_MEASURED')
    const ev = await t.db.query<{ action: string }>(`SELECT action FROM audit_events WHERE entity_id = $1 ORDER BY created_at, action`, [m1])
    expect(ev.rows.map((x) => x.action).sort()).toEqual(['MEASUREMENT_APPROVE', 'MEASUREMENT_CREATED', 'MEASUREMENT_LINE_SET', 'MEASUREMENT_LINE_SET', 'MEASUREMENT_RETURN', 'MEASUREMENT_SUBMIT', 'MEASUREMENT_SUBMIT'])
  })
  it('isolation: other tenant and non-members get 404 everywhere', async () => {
    const out = (await t.call(t.tokA, 'POST', '/tenant/members', { email: 'out@b.mz', name: 'Out', role: 'MEMBER' })).json.userId
    for (const tk of [t.tokB, t.tok(out, t.A.tenantId)]) {
      expect((await t.call(tk, 'GET', `/boq/${v1}`)).status).toBe(404)
      expect((await t.call(tk, 'GET', `/projects/${p}/boq`)).status).toBe(404)
      expect((await t.call(tk, 'POST', `/boq/${v1}/items`, { chapter: 'X', code: 'Q', description: 'qq', unit: 'm', quantity: '1', unitPrice: '1' })).status).toBe(404)
      expect((await t.call(tk, 'GET', `/measurements/${m1}`)).status).toBe(404)
      expect((await t.call(tk, 'GET', `/projects/${p}/measurements`)).status).toBe(404)
      expect((await t.call(tk, 'PUT', `/measurements/${m1}/lines/${cur['1.1']}`, { quantity: '1' })).status).toBe(404)
      expect((await t.call(tk, 'POST', `/measurements/${m1}/transitions`, { action: 'approve' })).status).toBe(404)
    }
  })
})
