import type { Db, Q } from '../db/client.js'
import type { Ctx } from '../authz/policy.js'
import { requireProject, projectRole, isUuid } from '../authz/policy.js'
import { AppError, notFound, forbidden } from '../http/errors.js'
import { audit } from './audit.js'

/**
 * AGZ-S6 — BoQ (§6.4) and measurements (§6.14).
 * Money: numeric in Postgres, decimal strings in JSON, never JS floats; all arithmetic happens in SQL.
 * Taxes, indirect costs, contingency and advances are not configured → reported as NÃO DISPONÍVEL, never assumed.
 */
export const NA = 'NÃO DISPONÍVEL'
const pad = (p: string, n: number) => `${p}-${String(n).padStart(4, '0')}`
const lockProject = (q: Q, ctx: Ctx, projectId: string) =>
  q.query(`SELECT id FROM projects WHERE id = $1 AND tenant_id = $2 FOR UPDATE`, [projectId, ctx.tenantId])
const isPM = async (q: Q, ctx: Ctx, projectId: string) => { const r = await projectRole(q, ctx, projectId); return r === 'ADMIN' || r === 'PROJECT_MANAGER' }
const isWriter = async (q: Q, ctx: Ctx, projectId: string) => { const r = await projectRole(q, ctx, projectId); return r === 'ADMIN' || r === 'PROJECT_MANAGER' || r === 'CONTRIBUTOR' }
const sod = (what: string) => new AppError(403, 'SEGREGATION_OF_DUTIES', `Quem ${what} não pode aprovar o mesmo registo.`)

/* ───────────── BoQ versions ───────────── */
type Ver = { id: string; project_id: string; version_no: number; currency: string; status: 'DRAFT' | 'CURRENT' | 'SUPERSEDED'; created_by: string } & Record<string, unknown>
const VSEL = `SELECT v.id, v.project_id, v.version_no, v.currency, v.status, v.notes, v.created_by, uc.name AS created_by_name,
  v.approved_by, ua.name AS approved_by_name, v.approved_at, v.created_at,
  (SELECT count(*)::int FROM boq_items i WHERE i.version_id = v.id) AS items,
  (SELECT COALESCE(sum(round(i.quantity * i.unit_price, 2)), 0)::numeric(20,2) FROM boq_items i WHERE i.version_id = v.id) AS total
  FROM boq_versions v JOIN users uc ON uc.id = v.created_by LEFT JOIN users ua ON ua.id = v.approved_by`

async function loadVer(q: Q, ctx: Ctx, id: string, lock = false): Promise<Ver> {
  if (!isUuid(id)) throw notFound('Mapa de quantidades')
  const r = (await q.query<Ver>(`${VSEL} WHERE v.id = $1 AND v.tenant_id = $2${lock ? ' FOR UPDATE OF v' : ''}`, [id, ctx.tenantId])).rows[0]
  if (!r) throw notFound('Mapa de quantidades')
  await requireProject(q, ctx, r.project_id, 'project.read')
  return r
}

export async function createBoqVersion(db: Db, ctx: Ctx, projectId: string, input: { currency?: string; notes?: string }) {
  return db.tx(async (q) => {
    await requireProject(q, ctx, projectId, 'boq.write')
    await lockProject(q, ctx, projectId)
    const vs = (await q.query<{ id: string; status: string; currency: string; version_no: number }>(
      `SELECT id, status, currency, version_no FROM boq_versions WHERE project_id = $1 AND tenant_id = $2 ORDER BY version_no DESC`, [projectId, ctx.tenantId])).rows
    const draft = vs.find((v) => v.status === 'DRAFT')
    if (draft) throw new AppError(409, 'BOQ_DRAFT_EXISTS', 'Já existe uma revisão em rascunho deste mapa.', { id: draft.id })
    const cur = vs.find((v) => v.status === 'CURRENT')
    if (!cur && !input.currency) throw new AppError(422, 'CURRENCY_REQUIRED', 'Indique a moeda do mapa de quantidades.')
    if (cur && input.currency && input.currency !== cur.currency)
      throw new AppError(422, 'CURRENCY_MISMATCH', `A moeda do contrato é ${cur.currency}; conversões cambiais não estão configuradas.`)
    const currency = cur?.currency ?? input.currency!
    const [v] = (await q.query<{ id: string; version_no: number }>(
      `INSERT INTO boq_versions (tenant_id, project_id, version_no, currency, notes, created_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id, version_no, status, currency`,
      [ctx.tenantId, projectId, (vs[0]?.version_no ?? 0) + 1, currency, input.notes ?? null, ctx.userId])).rows
    if (cur) await q.query(
      `INSERT INTO boq_items (tenant_id, version_id, chapter, code, description, unit, quantity, unit_price)
       SELECT tenant_id, $1, chapter, code, description, unit, quantity, unit_price FROM boq_items WHERE version_id = $2`, [v.id, cur.id])
    await audit(q, ctx, { action: 'BOQ_VERSION_CREATED', entityType: 'BoqVersion', entityId: v.id, projectId, next: { versionNo: v.version_no, currency, basedOn: cur?.id ?? null } })
    return v
  })
}

export async function listBoqVersions(db: Db, ctx: Ctx, projectId: string) {
  await requireProject(db, ctx, projectId, 'project.read')
  return (await db.query(`${VSEL} WHERE v.project_id = $1 AND v.tenant_id = $2 ORDER BY v.version_no DESC`, [projectId, ctx.tenantId])).rows
}

export async function getBoqVersion(db: Db, ctx: Ctx, id: string) {
  const v = await loadVer(db, ctx, id)
  const items = (await db.query(
    `SELECT id, chapter, code, description, unit, quantity, unit_price, round(quantity * unit_price, 2)::numeric(20,2) AS amount
       FROM boq_items WHERE version_id = $1 AND tenant_id = $2 ORDER BY chapter, code`, [id, ctx.tenantId])).rows
  const chapters = (await db.query(
    `SELECT chapter, sum(round(quantity * unit_price, 2))::numeric(20,2) AS subtotal FROM boq_items WHERE version_id = $1 AND tenant_id = $2 GROUP BY chapter ORDER BY chapter`,
    [id, ctx.tenantId])).rows
  const draft = v.status === 'DRAFT'
  const pm = await isPM(db, ctx, v.project_id)
  return {
    ...v, items, chapters,
    budget: { itemsTotal: v.total, indirects: NA, contingency: NA, taxes: NA, total: NA,
      note: 'Indiretos, contingência e impostos não estão configurados; o orçamento total não é calculado sem configuração validada.' },
    canEdit: draft && (await isWriter(db, ctx, v.project_id)),
    canApprove: draft && pm && v.created_by !== ctx.userId && (v.items as number) > 0,
  }
}

export interface ItemInput { chapter: string; code: string; description: string; unit: string; quantity: string; unitPrice: string }

async function draftFor(q: Q, ctx: Ctx, versionId: string) {
  const v = await loadVer(q, ctx, versionId, true)
  await requireProject(q, ctx, v.project_id, 'boq.write')
  if (v.status !== 'DRAFT') throw new AppError(409, 'BOQ_LOCKED', 'Só uma revisão em rascunho pode ser alterada. Crie uma nova revisão.')
  return v
}

export async function addBoqItem(db: Db, ctx: Ctx, versionId: string, it: ItemInput) {
  return db.tx(async (q) => {
    const v = await draftFor(q, ctx, versionId)
    const dup = await q.query(`SELECT 1 FROM boq_items WHERE version_id = $1 AND code = $2`, [versionId, it.code])
    if (dup.rows.length) throw new AppError(409, 'BOQ_CODE_EXISTS', `O código ${it.code} já existe nesta revisão.`)
    const [r] = (await q.query<{ id: string }>(
      `INSERT INTO boq_items (tenant_id, version_id, chapter, code, description, unit, quantity, unit_price) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       RETURNING id, code, quantity, unit_price, round(quantity * unit_price, 2)::numeric(20,2) AS amount`,
      [ctx.tenantId, versionId, it.chapter, it.code, it.description, it.unit, it.quantity, it.unitPrice])).rows
    await audit(q, ctx, { action: 'BOQ_ITEM_ADDED', entityType: 'BoqItem', entityId: r.id, projectId: v.project_id, next: it })
    return r
  })
}

export async function updateBoqItem(db: Db, ctx: Ctx, versionId: string, itemId: string, patch: Partial<Omit<ItemInput, 'code'>>) {
  return db.tx(async (q) => {
    const v = await draftFor(q, ctx, versionId)
    if (!isUuid(itemId)) throw notFound('Item')
    const prev = (await q.query<Record<string, unknown>>(`SELECT chapter, description, unit, quantity, unit_price FROM boq_items WHERE id = $1 AND version_id = $2 AND tenant_id = $3`,
      [itemId, versionId, ctx.tenantId])).rows[0]
    if (!prev) throw notFound('Item')
    const map: Record<string, string> = { chapter: 'chapter', description: 'description', unit: 'unit', quantity: 'quantity', unitPrice: 'unit_price' }
    const sets: string[] = []; const params: unknown[] = []
    for (const [k, col] of Object.entries(map)) {
      const val = patch[k as keyof typeof patch]
      if (val !== undefined) { params.push(val); sets.push(`${col} = $${params.length}`) }
    }
    if (!sets.length) throw new AppError(422, 'NOTHING_TO_UPDATE', 'Nada para alterar.')
    params.push(itemId)
    const [r] = (await q.query(`UPDATE boq_items SET ${sets.join(', ')} WHERE id = $${params.length}
      RETURNING id, code, quantity, unit_price, round(quantity * unit_price, 2)::numeric(20,2) AS amount`, params)).rows
    await audit(q, ctx, { action: 'BOQ_ITEM_UPDATED', entityType: 'BoqItem', entityId: itemId, projectId: v.project_id, previous: prev, next: patch })
    return r
  })
}

export async function removeBoqItem(db: Db, ctx: Ctx, versionId: string, itemId: string) {
  return db.tx(async (q) => {
    const v = await draftFor(q, ctx, versionId)
    if (!isUuid(itemId)) throw notFound('Item')
    const prev = (await q.query(`DELETE FROM boq_items WHERE id = $1 AND version_id = $2 AND tenant_id = $3 RETURNING chapter, code, description, unit, quantity, unit_price`,
      [itemId, versionId, ctx.tenantId])).rows[0]
    if (!prev) throw notFound('Item')
    await audit(q, ctx, { action: 'BOQ_ITEM_REMOVED_FROM_DRAFT', entityType: 'BoqItem', entityId: itemId, projectId: v.project_id, previous: prev })
    return { ok: true }
  })
}

/** Approved measured cumulative per item code for a project (only APPROVED measurements count). */
const MEASURED = `SELECT bi.code, sum(ml.quantity) AS q FROM measurement_lines ml
  JOIN measurements m ON m.id = ml.measurement_id JOIN boq_items bi ON bi.id = ml.item_id
  WHERE m.project_id = $1 AND m.tenant_id = $2 AND m.status = 'APPROVED' AND m.id <> $3 GROUP BY bi.code`

export async function approveBoqVersion(db: Db, ctx: Ctx, versionId: string) {
  return db.tx(async (q) => {
    const v = await loadVer(q, ctx, versionId, true)
    await requireProject(q, ctx, v.project_id, 'boq.approve')
    if (v.status !== 'DRAFT') throw new AppError(409, 'INVALID_TRANSITION', 'Só uma revisão em rascunho pode ser aprovada.')
    if (v.created_by === ctx.userId) throw sod('preparou a revisão')
    if (!(v.items as number)) throw new AppError(422, 'BOQ_EMPTY', 'O mapa não tem itens.')
    await lockProject(q, ctx, v.project_id)
    const open = await q.query(`SELECT 1 FROM measurements WHERE project_id = $1 AND tenant_id = $2 AND status IN ('DRAFT','SUBMITTED','RETURNED')`, [v.project_id, ctx.tenantId])
    if (open.rows.length) throw new AppError(409, 'MEASUREMENT_OPEN', 'Há uma medição em curso. Conclua-a antes de aprovar nova revisão do mapa.')
    const below = (await q.query<{ code: string; measured: string; quantity: string | null }>(
      `WITH m AS (${MEASURED}) SELECT m.code, m.q AS measured, i.quantity FROM m LEFT JOIN boq_items i ON i.version_id = $4 AND i.code = m.code
        WHERE i.id IS NULL OR i.quantity < m.q`, [v.project_id, ctx.tenantId, '00000000-0000-0000-0000-000000000000', versionId])).rows
    if (below.length) throw new AppError(422, 'BELOW_MEASURED', 'A revisão reduz quantidades abaixo do já medido e aprovado.', { items: below })
    const prev = (await q.query<{ id: string }>(`UPDATE boq_versions SET status = 'SUPERSEDED' WHERE project_id = $1 AND tenant_id = $2 AND status = 'CURRENT' RETURNING id`,
      [v.project_id, ctx.tenantId])).rows[0]
    await q.query(`UPDATE boq_versions SET status = 'CURRENT', approved_by = $2, approved_at = now() WHERE id = $1`, [versionId, ctx.userId])
    await audit(q, ctx, { action: 'BOQ_VERSION_APPROVED', entityType: 'BoqVersion', entityId: versionId, projectId: v.project_id,
      previous: { status: 'DRAFT', superseded: prev?.id ?? null }, next: { status: 'CURRENT', total: v.total, currency: v.currency } })
    return { id: versionId, status: 'CURRENT', superseded: prev?.id ?? null }
  })
}

/* ───────────── Measurements ───────────── */
type MStatus = 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'RETURNED'
export type MAction = 'submit' | 'approve' | 'return'
export const M_ACTIONS: MAction[] = ['submit', 'approve', 'return']
type Meas = { id: string; project_id: string; version_id: string; number: number; status: MStatus; created_by: string; retention_pct: string | null; currency: string } & Record<string, unknown>
const MSEL = `SELECT m.id, m.project_id, m.version_id, v.version_no, v.currency, m.number, to_char(m.period_start,'YYYY-MM-DD') AS period_start,
  to_char(m.period_end,'YYYY-MM-DD') AS period_end, m.timezone, m.retention_pct, m.status, m.created_by, uc.name AS created_by_name,
  m.approved_by, ua.name AS approved_by_name, m.approved_at, m.created_at
  FROM measurements m JOIN boq_versions v ON v.id = m.version_id JOIN users uc ON uc.id = m.created_by LEFT JOIN users ua ON ua.id = m.approved_by`
const EDITABLE: MStatus[] = ['DRAFT', 'RETURNED']

async function loadMeas(q: Q, ctx: Ctx, id: string, lock = false): Promise<Meas> {
  if (!isUuid(id)) throw notFound('Medição')
  const r = (await q.query<Meas>(`${MSEL} WHERE m.id = $1 AND m.tenant_id = $2${lock ? ' FOR UPDATE OF m' : ''}`, [id, ctx.tenantId])).rows[0]
  if (!r) throw notFound('Medição')
  await requireProject(q, ctx, r.project_id, 'project.read')
  return { ...r, code: pad('MED', r.number) }
}

/** The measurement sheet: contracted, previous, period, cumulative, balance and amount per BoQ item — computed in SQL. */
async function sheet(q: Q, ctx: Ctx, m: Meas) {
  const rows = (await q.query<{ cumulative: string; contracted: string; over: boolean } & Record<string, unknown>>(
    `WITH prev AS (${MEASURED}), cur AS (SELECT item_id, quantity, note FROM measurement_lines WHERE measurement_id = $3)
     SELECT i.id AS item_id, i.chapter, i.code, i.description, i.unit, i.quantity AS contracted, i.unit_price,
       COALESCE(p.q, 0)::numeric(18,4) AS previous, COALESCE(c.quantity, 0)::numeric(18,4) AS period,
       (COALESCE(p.q, 0) + COALESCE(c.quantity, 0))::numeric(18,4) AS cumulative,
       (i.quantity - COALESCE(p.q, 0) - COALESCE(c.quantity, 0))::numeric(18,4) AS balance,
       round(COALESCE(c.quantity, 0) * i.unit_price, 2)::numeric(20,2) AS amount,
       (COALESCE(p.q, 0) + COALESCE(c.quantity, 0)) > i.quantity AS over, c.note
     FROM boq_items i LEFT JOIN prev p ON p.code = i.code LEFT JOIN cur c ON c.item_id = i.id
     WHERE i.version_id = $4 AND i.tenant_id = $2 ORDER BY i.chapter, i.code`,
    [m.project_id, ctx.tenantId, m.id, m.version_id])).rows
  const t = (await q.query<{ gross: string; retention: string | null; net: string | null }>(
    `SELECT g.gross, CASE WHEN $3::numeric IS NULL THEN NULL ELSE round(g.gross * $3::numeric / 100, 2)::numeric(20,2) END AS retention,
            CASE WHEN $3::numeric IS NULL THEN NULL ELSE (g.gross - round(g.gross * $3::numeric / 100, 2))::numeric(20,2) END AS net
       FROM (SELECT COALESCE(sum(round(ml.quantity * i.unit_price, 2)), 0)::numeric(20,2) AS gross
               FROM measurement_lines ml JOIN boq_items i ON i.id = ml.item_id WHERE ml.measurement_id = $1 AND ml.tenant_id = $2) g`,
    [m.id, ctx.tenantId, m.retention_pct])).rows[0]
  return {
    rows,
    totals: { currency: m.currency, gross: t.gross, retentionPct: m.retention_pct ?? NA, retention: t.retention ?? NA,
      taxes: NA, advances: NA, otherDeductions: NA, netBeforeTaxes: t.net ?? NA },
  }
}

export async function createMeasurement(db: Db, ctx: Ctx, projectId: string, input: { periodStart: string; periodEnd: string; timezone: string; retentionPct?: string }) {
  return db.tx(async (q) => {
    await requireProject(q, ctx, projectId, 'boq.write')
    if (input.periodEnd < input.periodStart) throw new AppError(422, 'INVALID_PERIOD', 'O fim do período é anterior ao início.')
    await lockProject(q, ctx, projectId)
    const cur = (await q.query<{ id: string }>(`SELECT id FROM boq_versions WHERE project_id = $1 AND tenant_id = $2 AND status = 'CURRENT'`, [projectId, ctx.tenantId])).rows[0]
    if (!cur) throw new AppError(422, 'NO_CURRENT_BOQ', 'Não há mapa de quantidades aprovado para medir.')
    const open = (await q.query<{ id: string }>(`SELECT id FROM measurements WHERE project_id = $1 AND tenant_id = $2 AND status IN ('DRAFT','SUBMITTED','RETURNED')`,
      [projectId, ctx.tenantId])).rows[0]
    if (open) throw new AppError(409, 'MEASUREMENT_OPEN', 'Já existe uma medição em curso neste projeto.', { id: open.id })
    const last = (await q.query<{ end: string }>(`SELECT to_char(max(period_end),'YYYY-MM-DD') AS end FROM measurements WHERE project_id = $1 AND tenant_id = $2 AND status = 'APPROVED'`,
      [projectId, ctx.tenantId])).rows[0]
    if (last?.end && input.periodStart <= last.end) throw new AppError(409, 'PERIOD_OVERLAP', `O período tem de começar depois de ${last.end} (última medição aprovada).`)
    const n = (await q.query<{ n: number }>(`SELECT COALESCE(max(number), 0) + 1 AS n FROM measurements WHERE project_id = $1 AND tenant_id = $2`, [projectId, ctx.tenantId])).rows[0].n
    const [r] = (await q.query<{ id: string }>(
      `INSERT INTO measurements (tenant_id, project_id, version_id, number, period_start, period_end, timezone, retention_pct, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id, status`,
      [ctx.tenantId, projectId, cur.id, n, input.periodStart, input.periodEnd, input.timezone, input.retentionPct ?? null, ctx.userId])).rows
    await audit(q, ctx, { action: 'MEASUREMENT_CREATED', entityType: 'Measurement', entityId: r.id, projectId, next: { ...input, versionId: cur.id } })
    return { ...r, code: pad('MED', n) }
  })
}

export async function listMeasurements(db: Db, ctx: Ctx, projectId: string) {
  await requireProject(db, ctx, projectId, 'project.read')
  const rows = (await db.query<Meas>(
    `SELECT x.*, (SELECT COALESCE(sum(round(ml.quantity * i.unit_price, 2)), 0)::numeric(20,2) FROM measurement_lines ml JOIN boq_items i ON i.id = ml.item_id WHERE ml.measurement_id = x.id) AS gross
       FROM (${MSEL} WHERE m.project_id = $1 AND m.tenant_id = $2) x ORDER BY x.number DESC`, [projectId, ctx.tenantId])).rows
  return rows.map((r) => ({ ...r, code: pad('MED', r.number) }))
}

async function allowedFor(q: Q, ctx: Ctx, m: Meas): Promise<MAction[]> {
  const out: MAction[] = []
  const writer = await isWriter(q, ctx, m.project_id), pm = await isPM(q, ctx, m.project_id)
  if (EDITABLE.includes(m.status) && writer && (m.created_by === ctx.userId || pm)) out.push('submit')
  if (m.status === 'SUBMITTED' && pm) { if (m.created_by !== ctx.userId) out.push('approve'); out.push('return') }
  return out
}

export async function getMeasurement(db: Db, ctx: Ctx, id: string) {
  const m = await loadMeas(db, ctx, id)
  const allowed = await allowedFor(db, ctx, m)
  const canEdit = EDITABLE.includes(m.status) && (await isWriter(db, ctx, m.project_id)) && (m.created_by === ctx.userId || (await isPM(db, ctx, m.project_id)))
  return { ...m, ...(await sheet(db, ctx, m)), allowed, canEdit }
}

export async function setMeasurementLine(db: Db, ctx: Ctx, id: string, itemId: string, input: { quantity: string; note?: string }) {
  return db.tx(async (q) => {
    const m = await loadMeas(q, ctx, id, true)
    await requireProject(q, ctx, m.project_id, 'boq.write')
    if (!EDITABLE.includes(m.status)) throw new AppError(409, 'MEASUREMENT_LOCKED', 'Esta medição já não pode ser alterada.')
    if (m.created_by !== ctx.userId && !(await isPM(q, ctx, m.project_id))) throw forbidden('boq.write')
    if (!isUuid(itemId)) throw notFound('Item')
    const item = (await q.query<{ code: string }>(`SELECT code FROM boq_items WHERE id = $1 AND version_id = $2 AND tenant_id = $3`, [itemId, m.version_id, ctx.tenantId])).rows[0]
    if (!item) throw notFound('Item')
    const chk = (await q.query<{ over: boolean; previous: string; contracted: string }>(
      `WITH prev AS (${MEASURED}) SELECT (COALESCE((SELECT q FROM prev WHERE code = $4), 0) + $5::numeric) > i.quantity AS over,
         COALESCE((SELECT q FROM prev WHERE code = $4), 0)::numeric(18,4) AS previous, i.quantity AS contracted FROM boq_items i WHERE i.id = $6`,
      [m.project_id, ctx.tenantId, m.id, item.code, input.quantity, itemId])).rows[0]
    if (chk.over) throw new AppError(422, 'CUMULATIVE_EXCEEDS_CONTRACT',
      `O acumulado excede a quantidade contratada (${chk.contracted}; já medido ${chk.previous}). É necessária uma variação autorizada e nova revisão do mapa.`)
    const prev = (await q.query(`SELECT quantity, note FROM measurement_lines WHERE measurement_id = $1 AND item_id = $2`, [id, itemId])).rows[0]
    await q.query(
      `INSERT INTO measurement_lines (tenant_id, measurement_id, item_id, quantity, note) VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (measurement_id, item_id) DO UPDATE SET quantity = EXCLUDED.quantity, note = EXCLUDED.note, updated_at = now()`,
      [ctx.tenantId, id, itemId, input.quantity, input.note ?? null])
    await audit(q, ctx, { action: 'MEASUREMENT_LINE_SET', entityType: 'Measurement', entityId: id, projectId: m.project_id,
      previous: prev ?? null, next: { itemId, code: item.code, ...input } })
    return getMeasurementTx(q, ctx, id)
  })
}

async function getMeasurementTx(q: Q, ctx: Ctx, id: string) {
  const m = await loadMeas(q, ctx, id)
  return { ...m, ...(await sheet(q, ctx, m)), allowed: await allowedFor(q, ctx, m) }
}

export async function transitionMeasurement(db: Db, ctx: Ctx, id: string, action: MAction, reason?: string) {
  return db.tx(async (q) => {
    const m = await loadMeas(q, ctx, id, true)
    const allowed = await allowedFor(q, ctx, m)
    if (action === 'approve' && m.status === 'SUBMITTED' && m.created_by === ctx.userId && (await isPM(q, ctx, m.project_id))) throw sod('mediu')
    if (!allowed.includes(action)) {
      const valid = (action === 'submit' && EDITABLE.includes(m.status)) || (action !== 'submit' && m.status === 'SUBMITTED')
      throw valid ? forbidden('boq.approve') : new AppError(409, 'INVALID_TRANSITION', `Ação "${action}" inválida no estado ${m.status}.`)
    }
    const s = await sheet(q, ctx, m)
    let next: MStatus
    if (action === 'submit') {
      if (!(await q.query(`SELECT 1 FROM measurement_lines WHERE measurement_id = $1 AND quantity > 0`, [id])).rows.length)
        throw new AppError(422, 'MEASUREMENT_EMPTY', 'A medição não tem quantidades.')
      next = 'SUBMITTED'
    } else if (action === 'approve') {
      const cur = (await q.query(`SELECT 1 FROM boq_versions WHERE id = $1 AND status = 'CURRENT'`, [m.version_id])).rows.length
      if (!cur) throw new AppError(409, 'BOQ_SUPERSEDED', 'O mapa de quantidades desta medição foi substituído.')
      next = 'APPROVED'
    } else {
      if (!reason?.trim()) throw new AppError(422, 'REASON_REQUIRED', 'Indique o motivo da devolução.')
      next = 'RETURNED'
    }
    const over = s.rows.filter((r) => r.over).map((r) => r.code)
    if (over.length && action !== 'return') throw new AppError(422, 'CUMULATIVE_EXCEEDS_CONTRACT', 'O acumulado excede a quantidade contratada.', { items: over })
    await q.query(`UPDATE measurements SET status = $2${next === 'APPROVED' ? ', approved_by = $3, approved_at = now()' : ''} WHERE id = $1`,
      next === 'APPROVED' ? [id, next, ctx.userId] : [id, next])
    await audit(q, ctx, { action: `MEASUREMENT_${action.toUpperCase()}`, entityType: 'Measurement', entityId: id, projectId: m.project_id,
      previous: { status: m.status }, next: { status: next, totals: s.totals }, reason: reason ?? undefined })
    return { id, status: next }
  })
}
