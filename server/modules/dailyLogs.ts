import type { Db, Q } from '../db/client.js'
import type { Ctx } from '../authz/policy.js'
import { requireProject, projectRole, isUuid } from '../authz/policy.js'
import { AppError, notFound, forbidden } from '../http/errors.js'
import { audit } from './audit.js'
import { addAttachment, listAttachments, type AttDeps, type AttMeta } from './attachments.js'

export type LogStatus = 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'RETURNED'
export type LogAction = 'submit' | 'approve' | 'return'
export const LOG_ACTIONS: LogAction[] = ['submit', 'approve', 'return']
export interface LogFields {
  weather?: string | null; workers?: number | null; equipment?: string | null; activities?: string | null
  interruptions?: string | null; incidents?: string | null; observations?: string | null
}
const FIELDS = ['weather', 'workers', 'equipment', 'activities', 'interruptions', 'incidents', 'observations'] as const
const EDITABLE: LogStatus[] = ['DRAFT', 'RETURNED']

type Row = { id: string; project_id: string; status: LogStatus; created_by: string } & Record<string, unknown>
const SELECT = `SELECT l.id, l.project_id, to_char(l.log_date,'YYYY-MM-DD') AS log_date, l.timezone, l.weather, l.workers, l.equipment,
  l.activities, l.interruptions, l.incidents, l.observations, l.status, l.created_by, u.name AS created_by_name, l.created_at, l.updated_at,
  (SELECT count(*)::int FROM attachments a WHERE a.tenant_id = l.tenant_id AND a.entity_type = 'DAILY_LOG' AND a.entity_id = l.id) AS photos
  FROM daily_logs l JOIN users u ON u.id = l.created_by`

async function load(q: Q, ctx: Ctx, id: string, lock = false): Promise<Row> {
  if (!isUuid(id)) throw notFound('Diário')
  const r = (await q.query<Row>(`${SELECT} WHERE l.id = $1 AND l.tenant_id = $2${lock ? ' FOR UPDATE OF l' : ''}`, [id, ctx.tenantId])).rows[0]
  if (!r) throw notFound('Diário')
  await requireProject(q, ctx, r.project_id, 'project.read') // non-member → 404
  return r
}

/** Writer = author or PM/admin with log.write; READ_ONLY/AUDITOR never write. */
async function canWrite(q: Q, ctx: Ctx, r: Row) {
  const role = await projectRole(q, ctx, r.project_id)
  if (role === 'ADMIN' || role === 'PROJECT_MANAGER') return true
  return r.created_by === ctx.userId && (role === 'DOCUMENT_CONTROLLER' || role === 'CONTRIBUTOR')
}
async function isApprover(q: Q, ctx: Ctx, projectId: string) {
  const role = await projectRole(q, ctx, projectId)
  return role === 'ADMIN' || role === 'PROJECT_MANAGER'
}

export async function createLog(db: Db, ctx: Ctx, projectId: string, input: { logDate: string; timezone: string } & LogFields) {
  return db.tx(async (q) => {
    await requireProject(q, ctx, projectId, 'log.write')
    const dup = await q.query(`SELECT id FROM daily_logs WHERE project_id = $1 AND tenant_id = $2 AND log_date = $3`, [projectId, ctx.tenantId, input.logDate])
    if (dup.rows.length) throw new AppError(409, 'DAILY_LOG_EXISTS', 'Já existe um diário para esta data neste projeto.', { id: (dup.rows[0] as { id: string }).id })
    const [r] = (await q.query<{ id: string }>(
      `INSERT INTO daily_logs (tenant_id, project_id, log_date, timezone, ${FIELDS.join(', ')}, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id, status`,
      [ctx.tenantId, projectId, input.logDate, input.timezone, ...FIELDS.map((k) => input[k] ?? null), ctx.userId])).rows
    await audit(q, ctx, { action: 'DAILY_LOG_CREATED', entityType: 'DailyLog', entityId: r.id, projectId, next: input })
    return r
  })
}

export async function listLogs(db: Db, ctx: Ctx, projectId: string) {
  await requireProject(db, ctx, projectId, 'project.read')
  return (await db.query(`${SELECT} WHERE l.project_id = $1 AND l.tenant_id = $2 ORDER BY l.log_date DESC`, [projectId, ctx.tenantId])).rows
}

export async function getLog(db: Db, ctx: Ctx, id: string) {
  const r = await load(db, ctx, id)
  const write = EDITABLE.includes(r.status) && await canWrite(db, ctx, r)
  const approve = r.status === 'SUBMITTED' && r.created_by !== ctx.userId && await isApprover(db, ctx, r.project_id)
  const allowed: LogAction[] = [...(write ? ['submit' as const] : []), ...(approve ? ['approve' as const, 'return' as const] : [])]
  return { ...r, attachments: await listAttachments(db, ctx, 'DAILY_LOG', id), canEdit: write, allowed }
}

export async function updateLog(db: Db, ctx: Ctx, id: string, patch: LogFields) {
  return db.tx(async (q) => {
    const r = await load(q, ctx, id, true)
    if (!(await canWrite(q, ctx, r))) throw forbidden('log.write')
    if (!EDITABLE.includes(r.status)) throw new AppError(409, 'LOG_LOCKED', 'Só é possível editar um diário em rascunho ou devolvido.', { status: r.status })
    const keys = FIELDS.filter((k) => k in patch)
    if (!keys.length) return { id, status: r.status }
    await q.query(`UPDATE daily_logs SET ${keys.map((k, i) => `${k} = $${i + 3}`).join(', ')}, updated_at = now() WHERE id = $1 AND tenant_id = $2`,
      [id, ctx.tenantId, ...keys.map((k) => patch[k] ?? null)])
    await audit(q, ctx, { action: 'DAILY_LOG_UPDATED', entityType: 'DailyLog', entityId: id, projectId: r.project_id,
      previous: Object.fromEntries(keys.map((k) => [k, r[k]])), next: Object.fromEntries(keys.map((k) => [k, patch[k] ?? null])) })
    return { id, status: r.status }
  })
}

export async function transitionLog(db: Db, ctx: Ctx, id: string, action: LogAction, reason?: string) {
  return db.tx(async (q) => {
    const r = await load(q, ctx, id, true)
    let to: LogStatus
    if (action === 'submit') {
      if (!(await canWrite(q, ctx, r))) throw forbidden('log.write')
      if (!EDITABLE.includes(r.status)) throw new AppError(409, 'INVALID_TRANSITION', `Não é possível submeter um diário em ${r.status}.`)
      to = 'SUBMITTED'
    } else {
      // Segregation of duties: approver must be PM/admin and not the author.
      if (!(await isApprover(q, ctx, r.project_id))) throw forbidden('log.approve')
      if (r.created_by === ctx.userId) throw new AppError(403, 'SEGREGATION_OF_DUTIES', 'Quem elaborou o diário não o pode aprovar nem devolver.')
      if (r.status !== 'SUBMITTED') throw new AppError(409, 'INVALID_TRANSITION', `Só um diário submetido pode ser ${action === 'approve' ? 'aprovado' : 'devolvido'}.`)
      if (action === 'return' && !reason?.trim()) throw new AppError(422, 'REASON_REQUIRED', 'O motivo é obrigatório.')
      to = action === 'approve' ? 'APPROVED' : 'RETURNED'
    }
    await q.query(`UPDATE daily_logs SET status = $1, updated_at = now() WHERE id = $2 AND tenant_id = $3`, [to, id, ctx.tenantId])
    await audit(q, ctx, { action: 'DAILY_LOG_' + action.toUpperCase(), entityType: 'DailyLog', entityId: id, projectId: r.project_id,
      previous: { status: r.status }, next: { status: to }, reason: action === 'return' ? reason!.trim() : null })
    return { id, status: to }
  })
}

export function addLogPhoto(deps: AttDeps, ctx: Ctx, id: string, file: { filename: string; bytes: Uint8Array }, meta: AttMeta) {
  return addAttachment(deps, ctx, 'DAILY_LOG', id, file, meta, async (q) => {
    const r = await load(q, ctx, id, true)
    if (!(await canWrite(q, ctx, r))) throw forbidden('log.write')
    if (!EDITABLE.includes(r.status)) throw new AppError(409, 'LOG_LOCKED', 'Só é possível juntar fotos a um diário em rascunho ou devolvido.')
    return { projectId: r.project_id, photosOnly: true }
  })
}
