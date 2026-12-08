import type { Db, Q } from '../db/client.js'
import type { Ctx } from '../authz/policy.js'
import { requireProject, projectRole, isUuid } from '../authz/policy.js'
import { AppError, notFound, forbidden } from '../http/errors.js'
import { audit } from './audit.js'
import { addAttachment, listAttachments, type AttDeps, type AttMeta } from './attachments.js'

const pad = (p: string, n: number) => `${p}-${String(n).padStart(4, '0')}`
const nextNumber = async (q: Q, table: 'inspections' | 'ncrs', ctx: Ctx, projectId: string) => {
  await q.query(`SELECT id FROM projects WHERE id = $1 AND tenant_id = $2 FOR UPDATE`, [projectId, ctx.tenantId])
  return (await q.query<{ n: number }>(`SELECT COALESCE(MAX(number),0)+1 AS n FROM ${table} WHERE project_id=$1 AND tenant_id=$2`, [projectId, ctx.tenantId])).rows[0].n
}
const isPM = async (q: Q, ctx: Ctx, projectId: string) => { const r = await projectRole(q, ctx, projectId); return r === 'ADMIN' || r === 'PROJECT_MANAGER' }
const isWriter = async (q: Q, ctx: Ctx, projectId: string) => {
  const r = await projectRole(q, ctx, projectId); return r === 'ADMIN' || r === 'PROJECT_MANAGER' || r === 'DOCUMENT_CONTROLLER' || r === 'CONTRIBUTOR'
}

/* ───────────── Inspections ───────────── */
type Insp = { id: string; project_id: string; number: number; status: 'OPEN' | 'PASSED' | 'FAILED'; hold_point: boolean; created_by: string } & Record<string, unknown>
const ISEL = `SELECT i.id, i.project_id, i.number, i.title, i.location, i.discipline, i.hold_point, i.status, i.created_by, uc.name AS created_by_name,
  i.completed_by, ud.name AS completed_by_name, i.completed_at, i.created_at,
  (SELECT count(*)::int FROM inspection_items x WHERE x.inspection_id = i.id) AS items_total,
  (SELECT count(*)::int FROM inspection_items x WHERE x.inspection_id = i.id AND x.result = 'FAIL') AS items_failed
  FROM inspections i JOIN users uc ON uc.id = i.created_by LEFT JOIN users ud ON ud.id = i.completed_by`
const ishape = <T extends { number: number }>(r: T) => ({ ...r, code: pad('INS', r.number) })

async function loadInsp(q: Q, ctx: Ctx, id: string, lock = false): Promise<Insp> {
  if (!isUuid(id)) throw notFound('Inspeção')
  const r = (await q.query<Insp>(`${ISEL} WHERE i.id = $1 AND i.tenant_id = $2${lock ? ' FOR UPDATE OF i' : ''}`, [id, ctx.tenantId])).rows[0]
  if (!r) throw notFound('Inspeção')
  await requireProject(q, ctx, r.project_id, 'project.read')
  return r
}

export async function createInspection(db: Db, ctx: Ctx, projectId: string, input: { title: string; location?: string; discipline?: string; holdPoint?: boolean; items: string[] }) {
  return db.tx(async (q) => {
    await requireProject(q, ctx, projectId, 'qa.write')
    const n = await nextNumber(q, 'inspections', ctx, projectId)
    const [r] = (await q.query<{ id: string }>(
      `INSERT INTO inspections (tenant_id, project_id, number, title, location, discipline, hold_point, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id, status`,
      [ctx.tenantId, projectId, n, input.title, input.location ?? null, input.discipline ?? null, input.holdPoint ?? false, ctx.userId])).rows
    for (const [i, d] of input.items.entries())
      await q.query(`INSERT INTO inspection_items (tenant_id, inspection_id, position, description) VALUES ($1,$2,$3,$4)`, [ctx.tenantId, r.id, i + 1, d])
    await audit(q, ctx, { action: 'INSPECTION_CREATED', entityType: 'Inspection', entityId: r.id, projectId, next: { ...input, number: n } })
    return { ...r, code: pad('INS', n) }
  })
}

export async function listInspections(db: Db, ctx: Ctx, projectId: string) {
  await requireProject(db, ctx, projectId, 'project.read')
  return (await db.query<{ number: number }>(`${ISEL} WHERE i.project_id = $1 AND i.tenant_id = $2 ORDER BY i.number DESC`, [projectId, ctx.tenantId])).rows.map(ishape)
}

/** Hold point sign-off: PM/admin who did not create the inspection (segregation of duties). */
async function canComplete(q: Q, ctx: Ctx, r: Insp) {
  if (r.hold_point) return r.created_by !== ctx.userId && await isPM(q, ctx, r.project_id)
  return (r.created_by === ctx.userId && await isWriter(q, ctx, r.project_id)) || await isPM(q, ctx, r.project_id)
}

export async function getInspection(db: Db, ctx: Ctx, id: string) {
  const r = await loadInsp(db, ctx, id)
  const items = (await db.query(`SELECT x.id, x.position, x.description, x.result, x.note, x.updated_at, u.name AS updated_by_name
    FROM inspection_items x LEFT JOIN users u ON u.id = x.updated_by WHERE x.inspection_id = $1 AND x.tenant_id = $2 ORDER BY x.position`, [id, ctx.tenantId])).rows
  const open = r.status === 'OPEN'
  const writer = await isWriter(db, ctx, r.project_id)
  const ncrs = (await db.query<{ number: number }>(`SELECT id, number, title, status FROM ncrs WHERE inspection_id = $1 AND tenant_id = $2 ORDER BY number`, [id, ctx.tenantId])).rows.map((n) => ({ ...n, code: pad('NCR', n.number) }))
  return { ...ishape(r), items, ncrs, attachments: await listAttachments(db, ctx, 'INSPECTION', id),
    canRecord: open && writer, canComplete: open && await canComplete(db, ctx, r), canRaiseNcr: r.status === 'FAILED' && writer }
}

export async function recordItem(db: Db, ctx: Ctx, id: string, itemId: string, input: { result: 'PASS' | 'FAIL' | 'NA'; note?: string }) {
  return db.tx(async (q) => {
    const r = await loadInsp(q, ctx, id, true)
    if (!(await isWriter(q, ctx, r.project_id))) throw forbidden('qa.write')
    if (r.status !== 'OPEN') throw new AppError(409, 'INSPECTION_LOCKED', 'A inspeção já foi concluída.')
    if (!isUuid(itemId)) throw notFound('Item')
    const prev = (await q.query<{ result: string; note: string | null }>(`SELECT result, note FROM inspection_items WHERE id = $1 AND inspection_id = $2 AND tenant_id = $3`, [itemId, id, ctx.tenantId])).rows[0]
    if (!prev) throw notFound('Item')
    if (input.result === 'FAIL' && !input.note?.trim()) throw new AppError(422, 'NOTE_REQUIRED', 'Descreva o defeito encontrado.')
    await q.query(`UPDATE inspection_items SET result = $1, note = $2, updated_by = $3, updated_at = now() WHERE id = $4 AND tenant_id = $5`,
      [input.result, input.note?.trim() || null, ctx.userId, itemId, ctx.tenantId])
    await audit(q, ctx, { action: 'INSPECTION_ITEM_RECORDED', entityType: 'Inspection', entityId: id, projectId: r.project_id,
      previous: { itemId, ...prev }, next: { itemId, result: input.result, note: input.note ?? null } })
    return { id: itemId, result: input.result }
  })
}

export async function completeInspection(db: Db, ctx: Ctx, id: string) {
  return db.tx(async (q) => {
    const r = await loadInsp(q, ctx, id, true)
    if (r.status !== 'OPEN') throw new AppError(409, 'INVALID_TRANSITION', 'A inspeção já foi concluída.')
    if (!(await canComplete(q, ctx, r))) {
      if (r.hold_point && r.created_by === ctx.userId) throw new AppError(403, 'SEGREGATION_OF_DUTIES', 'Um hold point tem de ser libertado por um gestor diferente de quem criou a inspeção.')
      throw forbidden('qa.approve')
    }
    const c = (await q.query<{ pending: number; failed: number }>(`SELECT count(*) FILTER (WHERE result='PENDING')::int AS pending,
      count(*) FILTER (WHERE result='FAIL')::int AS failed FROM inspection_items WHERE inspection_id = $1 AND tenant_id = $2`, [id, ctx.tenantId])).rows[0]
    if (c.pending > 0) throw new AppError(422, 'ITEMS_PENDING', `Faltam ${c.pending} itens por avaliar.`, { pending: c.pending })
    const to = c.failed > 0 ? 'FAILED' : 'PASSED'
    await q.query(`UPDATE inspections SET status = $1, completed_by = $2, completed_at = now() WHERE id = $3 AND tenant_id = $4`, [to, ctx.userId, id, ctx.tenantId])
    await audit(q, ctx, { action: 'INSPECTION_' + to, entityType: 'Inspection', entityId: id, projectId: r.project_id,
      previous: { status: 'OPEN' }, next: { status: to, failed: c.failed, holdPoint: r.hold_point } })
    return { id, status: to }
  })
}

export function addInspectionEvidence(deps: AttDeps, ctx: Ctx, id: string, file: { filename: string; bytes: Uint8Array }, meta: AttMeta) {
  return addAttachment(deps, ctx, 'INSPECTION', id, file, meta, async (q) => {
    const r = await loadInsp(q, ctx, id, true)
    if (!(await isWriter(q, ctx, r.project_id))) throw forbidden('qa.write')
    if (r.status !== 'OPEN') throw new AppError(409, 'INSPECTION_LOCKED', 'A inspeção já foi concluída.')
    return { projectId: r.project_id }
  })
}

/* ───────────── NCRs ───────────── */
export type NcrStatus = 'OPEN' | 'CONTAINED' | 'ROOT_CAUSE_REVIEW' | 'CORRECTIVE_ACTION_PENDING' | 'READY_FOR_REINSPECTION' | 'CLOSED' | 'REJECTED'
export type NcrAction = 'contain' | 'analyse' | 'plan' | 'ready' | 'close' | 'reinspect_fail' | 'reject'
type Who = 'author' | 'assignee' | 'pm' | 'writer'
const NT: Record<NcrAction, { from: NcrStatus[]; to: NcrStatus; who: Who[]; text?: 'root_cause' | 'corrective_action' | 'reason'; evidence?: boolean }> = {
  contain:        { from: ['OPEN'], to: 'CONTAINED', who: ['author', 'assignee', 'pm'], text: 'reason' },
  analyse:        { from: ['CONTAINED'], to: 'ROOT_CAUSE_REVIEW', who: ['assignee', 'pm'], text: 'root_cause' },
  plan:           { from: ['ROOT_CAUSE_REVIEW'], to: 'CORRECTIVE_ACTION_PENDING', who: ['assignee', 'pm'], text: 'corrective_action' },
  ready:          { from: ['CORRECTIVE_ACTION_PENDING'], to: 'READY_FOR_REINSPECTION', who: ['assignee', 'pm'], evidence: true },
  close:          { from: ['READY_FOR_REINSPECTION'], to: 'CLOSED', who: ['pm'], evidence: true },
  reinspect_fail: { from: ['READY_FOR_REINSPECTION'], to: 'CORRECTIVE_ACTION_PENDING', who: ['pm'], text: 'reason' },
  reject:         { from: ['OPEN', 'CONTAINED'], to: 'REJECTED', who: ['pm'], text: 'reason' },
}
export const NCR_ACTIONS = Object.keys(NT) as NcrAction[]

type Ncr = { id: string; project_id: string; number: number; status: NcrStatus; created_by: string; assignee_id: string | null } & Record<string, unknown>
const NSEL = `SELECT n.id, n.project_id, n.number, n.title, n.description, n.severity, n.inspection_id, i.number AS inspection_number,
  n.root_cause, n.corrective_action, n.assignee_id, ua.name AS assignee_name, n.due_at, n.status, n.created_by, uc.name AS created_by_name,
  n.closed_by, n.created_at, n.updated_at,
  (SELECT count(*)::int FROM attachments a WHERE a.tenant_id = n.tenant_id AND a.entity_type = 'NCR' AND a.entity_id = n.id) AS evidence
  FROM ncrs n JOIN users uc ON uc.id = n.created_by LEFT JOIN users ua ON ua.id = n.assignee_id LEFT JOIN inspections i ON i.id = n.inspection_id`
const nshape = <T extends { number: number; inspection_number?: number | null }>(r: T) =>
  ({ ...r, code: pad('NCR', r.number), inspection_code: r.inspection_number ? pad('INS', r.inspection_number) : null })

async function loadNcr(q: Q, ctx: Ctx, id: string, lock = false): Promise<Ncr> {
  if (!isUuid(id)) throw notFound('NCR')
  const r = (await q.query<Ncr>(`${NSEL} WHERE n.id = $1 AND n.tenant_id = $2${lock ? ' FOR UPDATE OF n' : ''}`, [id, ctx.tenantId])).rows[0]
  if (!r) throw notFound('NCR')
  await requireProject(q, ctx, r.project_id, 'project.read')
  return r
}
async function whoAmI(q: Q, ctx: Ctx, r: Ncr) {
  const s = new Set<Who>()
  if (await isPM(q, ctx, r.project_id)) s.add('pm')
  if (await isWriter(q, ctx, r.project_id)) { s.add('writer'); if (r.created_by === ctx.userId) s.add('author'); if (r.assignee_id === ctx.userId) s.add('assignee') }
  return s
}
const allowed = async (q: Q, ctx: Ctx, r: Ncr) => {
  const me = await whoAmI(q, ctx, r)
  // Closing validation: PM who did not raise the NCR (segregation of duties).
  return NCR_ACTIONS.filter((a) => NT[a].from.includes(r.status) && NT[a].who.some((w) => me.has(w)) && !(a === 'close' && r.created_by === ctx.userId))
}

export async function createNcr(db: Db, ctx: Ctx, projectId: string, input: { title: string; description: string; severity: 'MINOR' | 'MAJOR' | 'CRITICAL'; inspectionId?: string; assigneeId?: string; dueAt?: string }) {
  return db.tx(async (q) => {
    await requireProject(q, ctx, projectId, 'qa.write')
    if (input.inspectionId) {
      const i = (await q.query<{ status: string }>(`SELECT status FROM inspections WHERE id = $1 AND tenant_id = $2 AND project_id = $3`, [input.inspectionId, ctx.tenantId, projectId])).rows[0]
      if (!i) throw new AppError(422, 'INSPECTION_NOT_IN_PROJECT', 'A inspeção não pertence a este projeto.')
    }
    if (input.assigneeId) {
      const a = await q.query(`SELECT 1 FROM memberships m LEFT JOIN project_members pm ON pm.user_id = m.user_id AND pm.project_id = $3
        WHERE m.tenant_id = $1 AND m.user_id = $2 AND m.revoked_at IS NULL AND (pm.role IN ('PROJECT_MANAGER','DOCUMENT_CONTROLLER','CONTRIBUTOR') OR m.role IN ('TENANT_OWNER','TENANT_ADMIN'))`,
        [ctx.tenantId, input.assigneeId, projectId])
      if (!a.rows.length) throw new AppError(422, 'ASSIGNEE_NOT_IN_PROJECT', 'O responsável tem de ser membro do projeto com permissão de escrita.')
    }
    const n = await nextNumber(q, 'ncrs', ctx, projectId)
    const [r] = (await q.query<{ id: string }>(
      `INSERT INTO ncrs (tenant_id, project_id, number, title, description, severity, inspection_id, assignee_id, due_at, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id, status`,
      [ctx.tenantId, projectId, n, input.title, input.description, input.severity, input.inspectionId ?? null, input.assigneeId ?? null, input.dueAt ?? null, ctx.userId])).rows
    await audit(q, ctx, { action: 'NCR_OPENED', entityType: 'NCR', entityId: r.id, projectId, next: { ...input, number: n } })
    return { ...r, code: pad('NCR', n) }
  })
}

export async function listNcrs(db: Db, ctx: Ctx, projectId: string) {
  await requireProject(db, ctx, projectId, 'project.read')
  return (await db.query<{ number: number }>(`${NSEL} WHERE n.project_id = $1 AND n.tenant_id = $2 ORDER BY n.number DESC`, [projectId, ctx.tenantId])).rows.map(nshape)
}

export async function getNcr(db: Db, ctx: Ctx, id: string) {
  const r = await loadNcr(db, ctx, id)
  const me = await whoAmI(db, ctx, r)
  return { ...nshape(r as Ncr & { number: number }), attachments: await listAttachments(db, ctx, 'NCR', id), allowed: await allowed(db, ctx, r),
    canAddEvidence: me.has('writer') && r.status !== 'CLOSED' && r.status !== 'REJECTED' }
}

export async function transitionNcr(db: Db, ctx: Ctx, id: string, action: NcrAction, text?: string) {
  return db.tx(async (q) => {
    const r = await loadNcr(q, ctx, id, true)
    const t = NT[action]
    const me = await whoAmI(q, ctx, r)
    if (!t.who.some((w) => me.has(w))) throw forbidden('ncr.' + action)
    if (!t.from.includes(r.status)) throw new AppError(409, 'INVALID_TRANSITION', `Não é possível "${action}" uma NCR em ${r.status}.`, { from: r.status })
    if (action === 'close' && r.created_by === ctx.userId) throw new AppError(403, 'SEGREGATION_OF_DUTIES', 'Quem abriu a NCR não pode validar o seu fecho.')
    const txt = text?.trim()
    if (t.text && !txt) throw new AppError(422, 'TEXT_REQUIRED', t.text === 'root_cause' ? 'A causa-raiz é obrigatória.' : t.text === 'corrective_action' ? 'A ação corretiva é obrigatória.' : 'O motivo é obrigatório.')
    if (t.evidence && !(r.evidence as number)) throw new AppError(422, 'EVIDENCE_REQUIRED', 'É obrigatório juntar evidência antes deste passo.')
    const sets = ['status = $1', 'updated_at = now()']
    const params: unknown[] = [t.to, id, ctx.tenantId]
    if (t.text === 'root_cause' || t.text === 'corrective_action') { params.push(txt); sets.push(`${t.text} = $${params.length}`) }
    if (action === 'close') { params.push(ctx.userId); sets.push(`closed_by = $${params.length}`) }
    await q.query(`UPDATE ncrs SET ${sets.join(', ')} WHERE id = $2 AND tenant_id = $3`, params)
    await audit(q, ctx, { action: 'NCR_' + action.toUpperCase(), entityType: 'NCR', entityId: id, projectId: r.project_id,
      previous: { status: r.status }, next: { status: t.to, ...(t.text && t.text !== 'reason' ? { [t.text]: txt } : {}) }, reason: t.text === 'reason' ? txt : null })
    return { id, code: pad('NCR', r.number), status: t.to }
  })
}

export function addNcrEvidence(deps: AttDeps, ctx: Ctx, id: string, file: { filename: string; bytes: Uint8Array }, meta: AttMeta) {
  return addAttachment(deps, ctx, 'NCR', id, file, meta, async (q) => {
    const r = await loadNcr(q, ctx, id, true)
    if (!(await isWriter(q, ctx, r.project_id))) throw forbidden('qa.write')
    if (r.status === 'CLOSED' || r.status === 'REJECTED') throw new AppError(409, 'NCR_LOCKED', 'Não é possível juntar evidência a uma NCR fechada ou rejeitada.')
    return { projectId: r.project_id }
  })
}
