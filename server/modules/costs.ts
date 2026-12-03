import type { Db, Q } from '../db/client.js'
import type { Ctx } from '../authz/policy.js'
import { requireProject, projectRole, isUuid } from '../authz/policy.js'
import { AppError, notFound } from '../http/errors.js'
import { audit } from './audit.js'

/**
 * AGZ-S7 — cost control (§6.5).
 * Budget baseline = first approved BoQ revision (original). current = original + approved change orders.
 * Commitments, actual costs and payments are separate, append-only ledgers; corrections are reversals.
 * EAC = actual + ETC; variance = current − EAC. Without an ETC forecast, EAC and variance are NÃO DISPONÍVEL.
 * Taxes, retentions and advances are never mixed in here.
 */
export const NA = 'NÃO DISPONÍVEL'
const pad = (p: string, n: number) => `${p}-${String(n).padStart(4, '0')}`
export type Kind = 'COMMITMENT' | 'ACTUAL' | 'PAYMENT'

async function budgetCurrency(q: Q, ctx: Ctx, projectId: string) {
  const r = (await q.query<{ currency: string }>(`SELECT currency FROM boq_versions WHERE project_id = $1 AND tenant_id = $2 AND status = 'CURRENT'`,
    [projectId, ctx.tenantId])).rows[0]
  if (!r) throw new AppError(422, 'NO_BUDGET', 'Não há mapa de quantidades aprovado: o orçamento é NÃO DISPONÍVEL.')
  return r.currency
}
const sameCurrency = (cur: string, given: string) => {
  if (given !== cur) throw new AppError(422, 'CURRENCY_MISMATCH', `O orçamento está em ${cur}; conversões cambiais não estão configuradas.`)
}
const isPM = async (q: Q, ctx: Ctx, projectId: string) => { const r = await projectRole(q, ctx, projectId); return r === 'ADMIN' || r === 'PROJECT_MANAGER' }

export async function costSummary(db: Db, ctx: Ctx, projectId: string) {
  await requireProject(db, ctx, projectId, 'cost.read')
  const cur = (await db.query<{ currency: string }>(`SELECT currency FROM boq_versions WHERE project_id = $1 AND tenant_id = $2 AND status = 'CURRENT'`,
    [projectId, ctx.tenantId])).rows[0]
  if (!cur) return { currency: NA, original: NA, approvedChanges: NA, current: NA, committed: NA, actual: NA, paid: NA, payable: NA, uncommittedActual: NA,
    etc: NA, eac: NA, variance: NA, pendingChanges: NA, cashflow: [], notes: ['Não há mapa de quantidades aprovado: aprove um BoQ para ter orçamento.'] }
  const r = (await db.query<Record<string, string | null>>(
    `WITH orig AS (SELECT v.id FROM boq_versions v WHERE v.project_id = $1 AND v.tenant_id = $2 AND v.approved_at IS NOT NULL ORDER BY v.version_no LIMIT 1),
          led AS (SELECT kind, sum(amount) AS s FROM cost_entries WHERE project_id = $1 AND tenant_id = $2 GROUP BY kind),
          fc AS (SELECT etc, basis, created_at FROM cost_forecasts WHERE project_id = $1 AND tenant_id = $2 ORDER BY created_at DESC LIMIT 1)
     SELECT (SELECT COALESCE(sum(round(i.quantity * i.unit_price, 2)), 0) FROM boq_items i WHERE i.version_id = (SELECT id FROM orig))::numeric(20,2) AS original,
       (SELECT COALESCE(sum(amount), 0) FROM change_orders WHERE project_id = $1 AND tenant_id = $2 AND status = 'APPROVED')::numeric(20,2) AS approved_changes,
       (SELECT COALESCE(sum(amount), 0) FROM change_orders WHERE project_id = $1 AND tenant_id = $2 AND status = 'SUBMITTED')::numeric(20,2) AS pending_changes,
       COALESCE((SELECT s FROM led WHERE kind = 'COMMITMENT'), 0)::numeric(20,2) AS committed,
       COALESCE((SELECT s FROM led WHERE kind = 'ACTUAL'), 0)::numeric(20,2) AS actual,
       COALESCE((SELECT s FROM led WHERE kind = 'PAYMENT'), 0)::numeric(20,2) AS paid,
       (SELECT etc FROM fc)::numeric(20,2) AS etc, (SELECT basis FROM fc) AS etc_basis, (SELECT created_at::text FROM fc) AS etc_at`,
    [projectId, ctx.tenantId])).rows[0]
  const d = (await db.query<Record<string, string | null>>(
    `SELECT ($1::numeric + $2::numeric)::numeric(20,2) AS current, ($3::numeric - $4::numeric)::numeric(20,2) AS payable,
       GREATEST($3::numeric - $5::numeric, 0)::numeric(20,2) AS uncommitted_actual,
       CASE WHEN $6::numeric IS NULL THEN NULL ELSE ($3::numeric + $6::numeric)::numeric(20,2) END AS eac,
       CASE WHEN $6::numeric IS NULL THEN NULL ELSE ($1::numeric + $2::numeric - $3::numeric - $6::numeric)::numeric(20,2) END AS variance`,
    [r.original, r.approved_changes, r.actual, r.paid, r.committed, r.etc])).rows[0]
  const cashflow = (await db.query(
    `SELECT to_char(entry_date, 'YYYY-MM') AS month,
       sum(amount) FILTER (WHERE kind = 'ACTUAL')::numeric(20,2) AS actual, sum(amount) FILTER (WHERE kind = 'PAYMENT')::numeric(20,2) AS paid
     FROM cost_entries WHERE project_id = $1 AND tenant_id = $2 AND kind IN ('ACTUAL','PAYMENT') GROUP BY 1 ORDER BY 1`, [projectId, ctx.tenantId])).rows
  const notes = ['Impostos, retenções e adiantamentos não entram neste quadro.']
  if (!r.etc) notes.push('Sem previsão ETC registada: EAC e variação são NÃO DISPONÍVEL.')
  return {
    currency: cur.currency, original: r.original, approvedChanges: r.approved_changes, current: d.current, pendingChanges: r.pending_changes,
    committed: r.committed, actual: r.actual, paid: r.paid, payable: d.payable, uncommittedActual: d.uncommitted_actual,
    etc: r.etc ?? NA, etcBasis: r.etc_basis ?? NA, etcAt: r.etc_at ?? NA, eac: d.eac ?? NA, variance: d.variance ?? NA,
    cashflow: cashflow.map((m) => ({ ...m, actual: (m as { actual: string | null }).actual ?? '0.00', paid: (m as { paid: string | null }).paid ?? '0.00' })),
    canWrite: await isPM(db, ctx, projectId), notes,
  }
}

/* ───────────── Ledger ───────────── */
export interface EntryInput { kind: Kind; amount: string; currency: string; entryDate: string; timezone: string; description: string; counterparty?: string; reference?: string; boqCode?: string }

export async function addEntry(db: Db, ctx: Ctx, projectId: string, e: EntryInput) {
  return db.tx(async (q) => {
    await requireProject(q, ctx, projectId, 'cost.write')
    sameCurrency(await budgetCurrency(q, ctx, projectId), e.currency)
    if (e.boqCode) {
      const ok = await q.query(`SELECT 1 FROM boq_items i JOIN boq_versions v ON v.id = i.version_id WHERE v.project_id = $1 AND v.tenant_id = $2 AND v.status = 'CURRENT' AND i.code = $3`,
        [projectId, ctx.tenantId, e.boqCode])
      if (!ok.rows.length) throw new AppError(422, 'UNKNOWN_BOQ_CODE', `O código ${e.boqCode} não existe no mapa em vigor.`)
    }
    const [r] = (await q.query<{ id: string }>(
      `INSERT INTO cost_entries (tenant_id, project_id, kind, amount, currency, entry_date, timezone, counterparty, reference, description, boq_code, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id, kind, amount`,
      [ctx.tenantId, projectId, e.kind, e.amount, e.currency, e.entryDate, e.timezone, e.counterparty ?? null, e.reference ?? null, e.description, e.boqCode ?? null, ctx.userId])).rows
    await audit(q, ctx, { action: `COST_${e.kind}_RECORDED`, entityType: 'CostEntry', entityId: r.id, projectId, next: e })
    return r
  })
}

export async function reverseEntry(db: Db, ctx: Ctx, entryId: string, reason: string) {
  return db.tx(async (q) => {
    if (!isUuid(entryId)) throw notFound('Lançamento')
    const e = (await q.query<{ id: string; project_id: string; kind: Kind; amount: string; currency: string; reverses_id: string | null; description: string; timezone: string }>(
      `SELECT * FROM cost_entries WHERE id = $1 AND tenant_id = $2`, [entryId, ctx.tenantId])).rows[0]
    if (!e) throw notFound('Lançamento')
    await requireProject(q, ctx, e.project_id, 'cost.write')
    if (e.reverses_id) throw new AppError(409, 'IS_REVERSAL', 'Um estorno não pode ser estornado.')
    if ((await q.query(`SELECT 1 FROM cost_entries WHERE reverses_id = $1`, [entryId])).rows.length) throw new AppError(409, 'ALREADY_REVERSED', 'Este lançamento já foi estornado.')
    const [r] = (await q.query<{ id: string }>(
      `INSERT INTO cost_entries (tenant_id, project_id, kind, amount, currency, entry_date, timezone, counterparty, reference, description, boq_code, reverses_id, created_by)
       SELECT tenant_id, project_id, kind, -amount, currency, (now() AT TIME ZONE timezone)::date, timezone, counterparty, reference, $3, boq_code, id, $2
         FROM cost_entries WHERE id = $1 RETURNING id, kind, amount`, [entryId, ctx.userId, `Estorno: ${reason}`])).rows
    await audit(q, ctx, { action: 'COST_ENTRY_REVERSED', entityType: 'CostEntry', entityId: entryId, projectId: e.project_id, previous: { amount: e.amount }, next: { reversal: r.id }, reason })
    return r
  })
}

export async function listEntries(db: Db, ctx: Ctx, projectId: string) {
  await requireProject(db, ctx, projectId, 'cost.read')
  return (await db.query(
    `SELECT e.id, e.kind, e.amount, e.currency, to_char(e.entry_date,'YYYY-MM-DD') AS entry_date, e.timezone, e.counterparty, e.reference, e.description, e.boq_code,
       e.reverses_id, EXISTS (SELECT 1 FROM cost_entries r WHERE r.reverses_id = e.id) AS reversed, u.name AS created_by_name, e.created_at
     FROM cost_entries e JOIN users u ON u.id = e.created_by WHERE e.project_id = $1 AND e.tenant_id = $2 ORDER BY e.entry_date DESC, e.created_at DESC`,
    [projectId, ctx.tenantId])).rows
}

export async function addForecast(db: Db, ctx: Ctx, projectId: string, f: { etc: string; currency: string; basis: string }) {
  return db.tx(async (q) => {
    await requireProject(q, ctx, projectId, 'cost.write')
    sameCurrency(await budgetCurrency(q, ctx, projectId), f.currency)
    const [r] = (await q.query<{ id: string }>(`INSERT INTO cost_forecasts (tenant_id, project_id, etc, currency, basis, created_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id, etc`,
      [ctx.tenantId, projectId, f.etc, f.currency, f.basis, ctx.userId])).rows
    await audit(q, ctx, { action: 'COST_FORECAST_RECORDED', entityType: 'CostForecast', entityId: r.id, projectId, next: f })
    return r
  })
}

/* ───────────── Change orders ───────────── */
export async function createChangeOrder(db: Db, ctx: Ctx, projectId: string, c: { title: string; justification: string; amount: string; currency: string }) {
  return db.tx(async (q) => {
    await requireProject(q, ctx, projectId, 'change.create')
    sameCurrency(await budgetCurrency(q, ctx, projectId), c.currency)
    await q.query(`SELECT id FROM projects WHERE id = $1 AND tenant_id = $2 FOR UPDATE`, [projectId, ctx.tenantId])
    const n = (await q.query<{ n: number }>(`SELECT COALESCE(max(number), 0) + 1 AS n FROM change_orders WHERE project_id = $1 AND tenant_id = $2`, [projectId, ctx.tenantId])).rows[0].n
    const [r] = (await q.query<{ id: string }>(
      `INSERT INTO change_orders (tenant_id, project_id, number, title, justification, amount, currency, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id, status, amount`,
      [ctx.tenantId, projectId, n, c.title, c.justification, c.amount, c.currency, ctx.userId])).rows
    await audit(q, ctx, { action: 'CHANGE_ORDER_SUBMITTED', entityType: 'ChangeOrder', entityId: r.id, projectId, next: c })
    return { ...r, code: pad('CO', n) }
  })
}

export async function listChangeOrders(db: Db, ctx: Ctx, projectId: string) {
  await requireProject(db, ctx, projectId, 'cost.read')
  const pm = await isPM(db, ctx, projectId)
  const rows = (await db.query<{ number: number; status: string; created_by: string }>(
    `SELECT c.id, c.number, c.title, c.justification, c.amount, c.currency, c.status, c.decision_reason, c.created_by, uc.name AS created_by_name,
       ud.name AS decided_by_name, c.decided_at, c.created_at
     FROM change_orders c JOIN users uc ON uc.id = c.created_by LEFT JOIN users ud ON ud.id = c.decided_by
     WHERE c.project_id = $1 AND c.tenant_id = $2 ORDER BY c.number DESC`, [projectId, ctx.tenantId])).rows
  return rows.map((r) => ({ ...r, code: pad('CO', r.number), canDecide: r.status === 'SUBMITTED' && pm && r.created_by !== ctx.userId }))
}

export async function decideChangeOrder(db: Db, ctx: Ctx, id: string, decision: 'approve' | 'reject', reason?: string) {
  return db.tx(async (q) => {
    if (!isUuid(id)) throw notFound('Ordem de alteração')
    const c = (await q.query<{ id: string; project_id: string; status: string; created_by: string; amount: string }>(
      `SELECT id, project_id, status, created_by, amount FROM change_orders WHERE id = $1 AND tenant_id = $2 FOR UPDATE`, [id, ctx.tenantId])).rows[0]
    if (!c) throw notFound('Ordem de alteração')
    await requireProject(q, ctx, c.project_id, 'project.read')
    if (!(await isPM(q, ctx, c.project_id))) throw new AppError(403, 'FORBIDDEN', 'Só um gestor de projeto decide ordens de alteração.')
    if (c.status !== 'SUBMITTED') throw new AppError(409, 'INVALID_TRANSITION', 'Esta ordem de alteração já foi decidida.')
    if (c.created_by === ctx.userId) throw new AppError(403, 'SEGREGATION_OF_DUTIES', 'Quem propôs a alteração não a pode decidir.')
    if (decision === 'reject' && !reason?.trim()) throw new AppError(422, 'REASON_REQUIRED', 'Indique o motivo da rejeição.')
    const status = decision === 'approve' ? 'APPROVED' : 'REJECTED'
    await q.query(`UPDATE change_orders SET status = $2, decision_reason = $3, decided_by = $4, decided_at = now() WHERE id = $1`, [id, status, reason ?? null, ctx.userId])
    await audit(q, ctx, { action: `CHANGE_ORDER_${status}`, entityType: 'ChangeOrder', entityId: id, projectId: c.project_id,
      previous: { status: 'SUBMITTED' }, next: { status, amount: c.amount }, reason: reason ?? null })
    return { id, status }
  })
}
