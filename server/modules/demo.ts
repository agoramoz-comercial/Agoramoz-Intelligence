import type { Db } from '../db/client.js'
import { sign } from '../auth/token.js'
import { audit } from './audit.js'
import { createTenantWithOwner, inviteMember } from './tenancy.js'

/**
 * Daily reset of the public visitor demo (Watchlist). Nothing is deleted: a fresh tenant is provisioned
 * and seeded through the regular API (same rules, SoD and audit), then the demo users' memberships in
 * older demo tenants are revoked. Data is labelled DEMO; no real customer data is involved.
 */
export const DEMO_OWNER = 'watchlist@demo.agoramoz.app'
export const DEMO_REVIEWER = 'revisor@demo.agoramoz.app'
export const DEMO_TENANT = 'Agoramoz Demo'

type Call = (method: string, path: string, body: unknown, token: string) => Promise<{ status: number; json: any }>

export async function resetDemo(db: Db, secret: string, call: Call, tz = 'Africa/Maputo') {
  const { tenantId, ownerId } = await createTenantWithOwner(db, { tenantName: DEMO_TENANT, email: DEMO_OWNER, name: 'Watchlist (Visitante)' })
  const ctx = { userId: ownerId, tenantId, tenantRole: 'TENANT_OWNER' as const, correlationId: 'demo-reset' }
  const { userId: reviewerId } = await inviteMember(db, ctx, { email: DEMO_REVIEWER, name: 'Revisor Demo', role: 'TENANT_ADMIN' })
  const exp = Math.floor(Date.now() / 1000) + 900
  const A = sign({ sub: ownerId, tid: tenantId, exp }, secret)
  const R = sign({ sub: reviewerId, tid: tenantId, exp }, secret)

  const errors: string[] = []
  const req = async (m: string, p: string, b: unknown, t: string) => {
    const r = await call(m, p, b, t)
    if (r.status >= 400) errors.push(`${m} ${p} ${r.status} ${r.json?.error?.code ?? ''}`)
    return r.json ?? {}
  }
  const T = new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date())
  const d = (n: number) => new Date(Date.parse(T + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10)

  for (const [code, name] of [['DEMO-01', 'DEMO · Edifício Residencial Polana'], ['DEMO-02', 'DEMO · Armazém Logístico Matola']]) {
    const p = (await req('POST', '/projects', { code, name }, A)).id
    await req('POST', `/projects/${p}/members`, { userId: reviewerId, role: 'PROJECT_MANAGER' }, A)
    const boq = (await req('POST', `/projects/${p}/boq`, { currency: 'MZN', notes: 'Orçamento de demonstração' }, A)).id
    for (const [chapter, c, description, unit, quantity, unitPrice] of [
      ['1', '1.1', 'Escavação e movimento de terras', 'm3', '420', '850'], ['1', '1.2', 'Betão de limpeza C12/15', 'm3', '38', '6200'],
      ['2', '2.1', 'Betão armado C25/30 em fundações', 'm3', '115', '14500'], ['2', '2.2', 'Betão armado em pilares e lajes', 'm3', '260', '16800'],
      ['3', '3.1', 'Alvenaria de bloco de cimento 15 cm', 'm2', '1850', '1350'], ['4', '4.1', 'Reboco interior e exterior', 'm2', '3600', '420']])
      await req('POST', `/boq/${boq}/items`, { chapter, code: c, description, unit, quantity, unitPrice }, A)
    await req('POST', `/boq/${boq}/approve`, {}, R)
    await req('POST', `/projects/${p}/cost-entries`, { kind: 'COMMITMENT', amount: '1850000', currency: 'MZN', entryDate: d(-30), timezone: tz, description: 'DEMO · Contrato de fornecimento de betão', counterparty: 'Fornecedor Demo Lda' }, A)
    await req('POST', `/projects/${p}/cost-entries`, { kind: 'ACTUAL', amount: '412500.00', currency: 'MZN', entryDate: d(-20), timezone: tz, description: 'DEMO · Escavação concluída', boqCode: '1.1' }, A)
    await req('POST', `/projects/${p}/cost-entries`, { kind: 'ACTUAL', amount: '1320000.00', currency: 'MZN', entryDate: d(-8), timezone: tz, description: 'DEMO · Fundações (1.ª fatura)', boqCode: '2.1' }, A)
    await req('POST', `/projects/${p}/cost-forecasts`, { etc: '6400000', currency: 'MZN', basis: 'DEMO · Orçamento restante revisto' }, A)
    const co = (await req('POST', `/projects/${p}/change-orders`, { title: 'DEMO · Reforço de fundação', justification: 'Solo com capacidade inferior à prevista', amount: '275000', currency: 'MZN' }, A)).id
    await req('POST', `/change-orders/${co}/decision`, { decision: 'approve' }, R)
    await req('POST', `/projects/${p}/change-orders`, { title: 'DEMO · Alteração de caixilharia', justification: 'Pedido do dono de obra', amount: '120000', currency: 'MZN' }, A)
    const act: Record<string, string> = {}
    for (const [c, n, dur, st] of [['A', 'Estaleiro e implantação', 7, d(-35)], ['B', 'Escavação', 10], ['C', 'Fundações', 18],
      ['D', 'Estrutura', 40], ['E', 'Alvenarias', 25], ['M', 'Entrega da estrutura', 0]] as [string, string, number, string?][])
      act[c] = (await req('POST', `/projects/${p}/activities`, { code: c, name: n, durationDays: dur, ...(st ? { plannedStart: st } : {}) }, A)).id
    for (const [a, b] of [['A', 'B'], ['B', 'C'], ['C', 'D'], ['D', 'M'], ['D', 'E']])
      await req('POST', `/projects/${p}/activity-links`, { predId: act[a], succId: act[b], type: 'FS', lagDays: 0 }, A)
    const bl = (await req('POST', `/projects/${p}/baselines`, { reason: 'DEMO · Plano contratual' }, A)).id
    await req('POST', `/baselines/${bl}/decision`, { decision: 'approve' }, R)
    for (const [k, s, f] of [['A', -35, -28], ['B', -28, -16]] as [string, number, number][]) {
      await req('POST', `/activities/${act[k]}/progress`, { pct: '100', actualStart: d(s), actualFinish: d(f), tz }, A)
      await req('POST', `/activities/${act[k]}/progress/decision`, { decision: 'approve' }, R)
    }
    await req('POST', `/activities/${act.C}/progress`, { pct: '55', actualStart: d(-15), tz }, A)
    await req('POST', `/projects/${p}/daily-logs`, { logDate: d(-1), timezone: tz, weather: 'Sol, 31 °C', workers: 38, activities: 'DEMO · Armação e cofragem das sapatas' }, A)
    await req('POST', `/projects/${p}/rfis`, { subject: 'DEMO · Cota da sapata S4', question: 'Confirmar a cota de fundação da sapata S4 no eixo C.', discipline: 'Estruturas', dueAt: d(5) + 'T17:00:00+02:00', impactSchedule: true, assigneeId: reviewerId }, A)
    await req('POST', `/projects/${p}/inspections`, { title: 'DEMO · Armaduras antes de betonar', holdPoint: true, items: ['Recobrimento das armaduras', 'Espaçadores colocados', 'Limpeza da cofragem'] }, A)
  }

  // Seed failed → keep the previous demo live; revoke the new (incomplete) tenant instead.
  const keep = errors.length === 0
  const revoked = await db.tx(async (q) => {
    const { rows } = await q.query<{ tenant_id: string; user_id: string }>(
      `UPDATE memberships SET revoked_at = now()
        WHERE user_id IN ($1, $2) AND revoked_at IS NULL AND ${keep ? 'tenant_id <> $3' : 'tenant_id = $3'}
          AND tenant_id IN (SELECT tenant_id FROM memberships WHERE user_id = $1 AND role = 'TENANT_OWNER')
        RETURNING tenant_id, user_id`, [ownerId, reviewerId, tenantId])
    for (const r of rows) await audit(q, { tenantId: r.tenant_id, userId: ownerId, correlationId: 'demo-reset' },
      { action: 'MEMBERSHIP_REVOKED', entityType: 'Membership', entityId: r.user_id, next: { reason: 'demo-reset' } })
    return rows.length
  })
  return { ok: keep, tenantId: keep ? tenantId : null, revoked, errors }
}
