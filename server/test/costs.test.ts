import { beforeAll, describe, expect, it } from 'vitest'
import { setup } from './helpers'

let t: Awaited<ReturnType<typeof setup>>
let p: string, tEng: string, tRO: string, tPM2: string

beforeAll(async () => {
  t = await setup()
  p = (await t.call(t.tokA, 'POST', '/projects', { code: 'OBR-CS', name: 'Obra Custos' })).json.id
  const inv = async (email: string) => (await t.call(t.tokA, 'POST', '/tenant/members', { email, name: email, role: 'MEMBER' })).json.userId
  const eng = await inv('eng@c.mz'), ro = await inv('ro@c.mz'), pm2 = await inv('pm2@c.mz')
  await t.call(t.tokA, 'POST', `/projects/${p}/members`, { userId: eng, role: 'CONTRIBUTOR' })
  await t.call(t.tokA, 'POST', `/projects/${p}/members`, { userId: ro, role: 'READ_ONLY' })
  await t.call(t.tokA, 'POST', `/projects/${p}/members`, { userId: pm2, role: 'PROJECT_MANAGER' })
  tEng = t.tok(eng, t.A.tenantId); tRO = t.tok(ro, t.A.tenantId); tPM2 = t.tok(pm2, t.A.tenantId)
})

const entry = (tk: string, kind: string, amount: string, extra: Record<string, string> = {}) =>
  t.call(tk, 'POST', `/projects/${p}/cost-entries`, { kind, amount, currency: 'MZN', entryDate: '2026-11-15', timezone: 'Africa/Maputo', description: `${kind} ${amount}`, ...extra })

describe('AGZ-S7 costs', () => {
  it('no approved BoQ → budget NÃO DISPONÍVEL and entries refused', async () => {
    const s = (await t.call(tRO, 'GET', `/projects/${p}/costs`)).json
    expect([s.current, s.eac]).toEqual(['NÃO DISPONÍVEL', 'NÃO DISPONÍVEL'])
    expect((await entry(t.tokA, 'ACTUAL', '1')).json.error.code).toBe('NO_BUDGET')
    const v = (await t.call(tEng, 'POST', `/projects/${p}/boq`, { currency: 'MZN' })).json.id
    await t.call(tEng, 'POST', `/boq/${v}/items`, { chapter: '1', code: '1.1', description: 'Betão', unit: 'm3', quantity: '10', unitPrice: '100' })
    expect((await t.call(t.tokA, 'POST', `/boq/${v}/approve`)).json.status).toBe('CURRENT')
  })
  it('change orders: pending does not change budget; SoD; reject needs reason', async () => {
    const co = await t.call(tEng, 'POST', `/projects/${p}/change-orders`, { title: 'Reforço de fundação', justification: 'Solo pior que o previsto', amount: '250.50', currency: 'MZN' })
    expect([co.status, co.json.code, co.json.status]).toEqual([201, 'CO-0001', 'SUBMITTED'])
    expect((await t.call(tEng, 'POST', `/projects/${p}/change-orders`, { title: 'Xxx', justification: 'yyy', amount: '1', currency: 'USD' })).json.error.code).toBe('CURRENCY_MISMATCH')
    expect((await t.call(tEng, 'POST', `/projects/${p}/change-orders`, { title: 'Xxx', justification: 'yyy', amount: '0.00', currency: 'MZN' })).status).toBe(422)
    expect((await t.call(tRO, 'POST', `/projects/${p}/change-orders`, { title: 'Xxx', justification: 'yyy', amount: '1', currency: 'MZN' })).status).toBe(403)
    let s = (await t.call(tRO, 'GET', `/projects/${p}/costs`)).json
    expect([s.original, s.approvedChanges, s.pendingChanges, s.current]).toEqual(['1000.00', '0.00', '250.50', '1000.00'])
    expect((await t.call(tEng, 'POST', `/change-orders/${co.json.id}/decision`, { decision: 'approve' })).status).toBe(403)
    expect((await t.call(t.tokA, 'POST', `/change-orders/${co.json.id}/decision`, { decision: 'approve' })).json.status).toBe('APPROVED')
    expect((await t.call(t.tokA, 'POST', `/change-orders/${co.json.id}/decision`, { decision: 'reject', reason: 'x' })).status).toBe(409)
    const own = (await t.call(t.tokA, 'POST', `/projects/${p}/change-orders`, { title: 'Redução', justification: 'Menos cofragem', amount: '-50', currency: 'MZN' })).json.id
    expect((await t.call(t.tokA, 'GET', `/projects/${p}/change-orders`)).json.data.find((x: { id: string }) => x.id === own).canDecide).toBe(false)
    expect((await t.call(t.tokA, 'POST', `/change-orders/${own}/decision`, { decision: 'approve' })).json.error.code).toBe('SEGREGATION_OF_DUTIES')
    expect((await t.call(tPM2, 'POST', `/change-orders/${own}/decision`, { decision: 'reject' })).status).toBe(422)
    expect((await t.call(tPM2, 'POST', `/change-orders/${own}/decision`, { decision: 'reject', reason: 'Não justificado' })).json.status).toBe('REJECTED')
    s = (await t.call(tRO, 'GET', `/projects/${p}/costs`)).json
    expect([s.approvedChanges, s.pendingChanges, s.current]).toEqual(['250.50', '0.00', '1250.50'])
  })
  it('ledger keeps commitment/actual/payment apart; exact sums; EAC needs ETC; reversals only', async () => {
    expect((await entry(tEng, 'ACTUAL', '1')).status).toBe(403)
    expect((await entry(t.tokA, 'ACTUAL', '1.001')).status).toBe(422)
    expect((await entry(t.tokA, 'ACTUAL', '1', { currency: 'USD' })).json.error.code).toBe('CURRENCY_MISMATCH')
    expect((await entry(t.tokA, 'ACTUAL', '1', { boqCode: '9.9' })).json.error.code).toBe('UNKNOWN_BOQ_CODE')
    await entry(t.tokA, 'COMMITMENT', '600', { counterparty: 'Cimentos Lda' })
    await entry(t.tokA, 'ACTUAL', '400.10', { boqCode: '1.1' })
    const small = (await entry(t.tokA, 'ACTUAL', '0.20')).json.id
    await entry(t.tokA, 'PAYMENT', '300', { entryDate: '2026-12-02' })
    let s = (await t.call(tRO, 'GET', `/projects/${p}/costs`)).json
    expect([s.committed, s.actual, s.paid, s.payable, s.etc, s.eac, s.variance]).toEqual(['600.00', '400.30', '300.00', '100.30', 'NÃO DISPONÍVEL', 'NÃO DISPONÍVEL', 'NÃO DISPONÍVEL'])
    expect(s.cashflow).toEqual([{ month: '2026-11', actual: '400.30', paid: '0.00' }, { month: '2026-12', actual: '0.00', paid: '300.00' }])
    expect((await t.call(tEng, 'POST', `/projects/${p}/cost-forecasts`, { etc: '700', currency: 'MZN', basis: 'Orçamento restante' })).status).toBe(403)
    await t.call(t.tokA, 'POST', `/projects/${p}/cost-forecasts`, { etc: '700', currency: 'MZN', basis: 'Estimativa do encarregado' })
    s = (await t.call(tRO, 'GET', `/projects/${p}/costs`)).json
    expect([s.eac, s.variance]).toEqual(['1100.30', '150.20'])
    const rev = await t.call(t.tokA, 'POST', `/cost-entries/${small}/reverse`, { reason: 'Lançado em duplicado' })
    expect([rev.status, rev.json.amount]).toEqual([201, '-0.20'])
    expect((await t.call(t.tokA, 'POST', `/cost-entries/${small}/reverse`, { reason: 'outra vez' })).json.error.code).toBe('ALREADY_REVERSED')
    expect((await t.call(t.tokA, 'POST', `/cost-entries/${rev.json.id}/reverse`, { reason: 'estorno' })).json.error.code).toBe('IS_REVERSAL')
    expect((await t.call(tRO, 'GET', `/projects/${p}/costs`)).json.actual).toBe('400.10')
    await expect(t.db.query(`UPDATE cost_entries SET amount = 1 WHERE id = $1`, [small])).rejects.toThrow(/append-only/)
    await expect(t.db.query(`DELETE FROM cost_entries WHERE id = $1`, [small])).rejects.toThrow(/append-only/)
    const ev = await t.db.query<{ action: string }>(`SELECT action FROM audit_events WHERE project_id = $1 AND action LIKE 'COST_%'`, [p])
    expect(ev.rows.map((x) => x.action).sort()).toEqual(['COST_ACTUAL_RECORDED', 'COST_ACTUAL_RECORDED', 'COST_COMMITMENT_RECORDED', 'COST_ENTRY_REVERSED', 'COST_FORECAST_RECORDED', 'COST_PAYMENT_RECORDED'])
  })
  it('isolation: other tenant / non-member get 404', async () => {
    const out = (await t.call(t.tokA, 'POST', '/tenant/members', { email: 'out@c.mz', name: 'Out', role: 'MEMBER' })).json.userId
    const e = (await t.call(t.tokA, 'GET', `/projects/${p}/cost-entries`)).json.data[0].id
    const co = (await t.call(t.tokA, 'GET', `/projects/${p}/change-orders`)).json.data[0].id
    for (const tk of [t.tokB, t.tok(out, t.A.tenantId)]) {
      expect((await t.call(tk, 'GET', `/projects/${p}/costs`)).status).toBe(404)
      expect((await t.call(tk, 'GET', `/projects/${p}/cost-entries`)).status).toBe(404)
      expect((await entry(tk, 'ACTUAL', '1')).status).toBe(404)
      expect((await t.call(tk, 'POST', `/cost-entries/${e}/reverse`, { reason: 'xyz' })).status).toBe(404)
      expect((await t.call(tk, 'POST', `/change-orders/${co}/decision`, { decision: 'reject', reason: 'x' })).status).toBe(404)
    }
  })
})
