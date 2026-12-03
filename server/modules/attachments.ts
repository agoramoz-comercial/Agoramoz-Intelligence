import type { Db, Q } from '../db/client.js'
import type { Ctx } from '../authz/policy.js'
import { requireProject, isUuid } from '../authz/policy.js'
import { AppError, notFound } from '../http/errors.js'
import { detectFile, sha256, type ObjectStorage } from '../storage/storage.js'
import { audit } from './audit.js'

export type EntityType = 'DAILY_LOG' | 'RFI' | 'INSPECTION' | 'NCR'
export interface AttDeps { db: Db; storage: ObjectStorage; maxBytes: number }
export interface AttMeta { caption?: string; takenAt?: string }

const COLS = `a.id, a.kind, a.filename, a.mime, a.size_bytes::int AS size_bytes, a.sha256, a.caption, a.taken_at, a.validation_status,
  a.created_at, u.name AS uploaded_by_name`

/**
 * Stores bytes then inserts metadata inside the caller's transaction (same tx as the audit event).
 * `guard` runs the entity-specific authorization/state checks under lock before anything is written.
 */
export async function addAttachment(deps: AttDeps, ctx: Ctx, entity: EntityType, entityId: string,
  file: { filename: string; bytes: Uint8Array }, meta: AttMeta,
  guard: (q: Q) => Promise<{ projectId: string; photosOnly?: boolean }>) {
  const f = detectFile(file.filename, file.bytes, deps.maxBytes)
  const hash = sha256(file.bytes)
  return deps.db.tx(async (q) => {
    const { projectId, photosOnly } = await guard(q)
    const isImage = f.mime.startsWith('image/')
    if (photosOnly && !isImage) throw new AppError(415, 'PHOTO_REQUIRED', 'O diário só aceita fotografias (PNG ou JPG).')
    const id = (await q.query<{ id: string }>(`SELECT gen_random_uuid() AS id`)).rows[0].id
    const k = `tenant/${ctx.tenantId}/project/${projectId}/att/${entity.toLowerCase()}/${entityId}/${id}-${hash.slice(0, 16)}`
    await deps.storage.put(k, file.bytes)
    await q.query(
      `INSERT INTO attachments (id, tenant_id, project_id, entity_type, entity_id, kind, filename, mime, size_bytes, sha256, storage_key, caption, taken_at, uploaded_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
      [id, ctx.tenantId, projectId, entity, entityId, isImage ? 'PHOTO' : 'FILE', f.filename, f.mime, file.bytes.length, hash, k,
       meta.caption?.trim() || null, meta.takenAt ?? null, ctx.userId])
    await audit(q, ctx, { action: 'ATTACHMENT_ADDED', entityType: entity, entityId, projectId,
      next: { attachmentId: id, filename: f.filename, sha256: hash, size: file.bytes.length } })
    return { id, kind: isImage ? 'PHOTO' : 'FILE', filename: f.filename, sha256: hash }
  })
}

export async function listAttachments(q: Q, ctx: Ctx, entity: EntityType, entityId: string) {
  const { rows } = await q.query(
    `SELECT ${COLS} FROM attachments a JOIN users u ON u.id = a.uploaded_by
      WHERE a.tenant_id = $1 AND a.entity_type = $2 AND a.entity_id = $3 ORDER BY a.created_at`, [ctx.tenantId, entity, entityId])
  return rows
}

export async function downloadAttachment(deps: AttDeps, ctx: Ctx, id: string) {
  if (!isUuid(id)) throw notFound('Anexo')
  const a = (await deps.db.query<{ project_id: string; entity_type: string; entity_id: string; filename: string; mime: string; sha256: string; storage_key: string }>(
    `SELECT project_id, entity_type, entity_id, filename, mime, sha256, storage_key FROM attachments WHERE id = $1 AND tenant_id = $2`,
    [id, ctx.tenantId])).rows[0]
  if (!a) throw notFound('Anexo')
  await requireProject(deps.db, ctx, a.project_id, 'project.read')
  const bytes = await deps.storage.get(a.storage_key)
  if (sha256(bytes) !== a.sha256) throw new AppError(500, 'INTEGRITY_CHECK_FAILED', 'Falha de integridade do ficheiro.')
  await deps.db.tx((q) => audit(q, ctx, { action: 'ATTACHMENT_DOWNLOADED', entityType: a.entity_type, entityId: a.entity_id,
    projectId: a.project_id, next: { attachmentId: id } }))
  return { ...a, bytes }
}
