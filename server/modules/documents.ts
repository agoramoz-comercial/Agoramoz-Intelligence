import type { Db, Q } from '../db/client.js'
import type { Ctx } from '../authz/policy.js'
import { isUuid, requireProject } from '../authz/policy.js'
import { AppError, notFound } from '../http/errors.js'
import { detectFile, sha256, type ObjectStorage } from '../storage/storage.js'
import { audit } from './audit.js'

export interface Upload { filename: string; bytes: Uint8Array }
export interface DocDeps { db: Db; storage: ObjectStorage; maxBytes: number }

const key = (t: string, p: string, d: string, rev: number, hash: string) =>
  `tenant/${t}/project/${p}/doc/${d}/r${rev}-${hash.slice(0, 16)}`

async function loadDoc(q: Q, ctx: Ctx, documentId: string) {
  if (!isUuid(documentId)) throw notFound('Documento')
  const d = (await q.query<{ id: string; project_id: string; code: string; title: string; status: string }>(
    `SELECT id, project_id, code, title, status FROM documents WHERE id=$1 AND tenant_id=$2`, [documentId, ctx.tenantId])).rows[0]
  if (!d) throw notFound('Documento')
  return d
}

export async function createDocument(deps: DocDeps, ctx: Ctx, projectId: string, meta: { code: string; title: string }, file: Upload) {
  const f = detectFile(file.filename, file.bytes, deps.maxBytes)
  const hash = sha256(file.bytes)
  return deps.db.tx(async (q) => {
    await requireProject(q, ctx, projectId, 'document.create')
    const dup = await q.query(`SELECT 1 FROM documents WHERE project_id=$1 AND code=$2`, [projectId, meta.code])
    if (dup.rows.length) throw new AppError(409, 'DOCUMENT_CODE_TAKEN', 'Já existe um documento com este código no projeto.',
      undefined, 'PUBLISH_NEW_VERSION')
    const [doc] = (await q.query<{ id: string }>(
      `INSERT INTO documents (tenant_id, project_id, code, title, created_by) VALUES ($1,$2,$3,$4,$5) RETURNING id`,
      [ctx.tenantId, projectId, meta.code, meta.title, ctx.userId])).rows
    const k = key(ctx.tenantId, projectId, doc.id, 1, hash)
    await deps.storage.put(k, file.bytes)
    await q.query(
      `INSERT INTO document_versions (tenant_id, document_id, revision, filename, mime, size_bytes, sha256, storage_key, status, uploaded_by)
       VALUES ($1,$2,1,$3,$4,$5,$6,$7,'CURRENT',$8)`,
      [ctx.tenantId, doc.id, f.filename, f.mime, file.bytes.length, hash, k, ctx.userId])
    await audit(q, ctx, { action: 'DOCUMENT_UPLOADED', entityType: 'Document', entityId: doc.id, projectId,
      next: { code: meta.code, revision: 1, sha256: hash, size: file.bytes.length } })
    return { id: doc.id, code: meta.code, title: meta.title, status: 'DRAFT', currentRevision: 1, sha256: hash }
  })
}

/** New revision: previous becomes SUPERSEDED and is preserved, never deleted (§6.7). */
export async function publishVersion(deps: DocDeps, ctx: Ctx, documentId: string, file: Upload, reason: string) {
  const f = detectFile(file.filename, file.bytes, deps.maxBytes)
  const hash = sha256(file.bytes)
  return deps.db.tx(async (q) => {
    const doc = await loadDoc(q, ctx, documentId)
    await requireProject(q, ctx, doc.project_id, 'version.publish')
    // Row lock serializes concurrent publishers.
    const cur = (await q.query<{ revision: number; sha256: string }>(
      `SELECT revision, sha256 FROM document_versions WHERE document_id=$1 AND status='CURRENT' FOR UPDATE`, [doc.id])).rows[0]
    if (!cur) throw new AppError(409, 'NO_CURRENT_VERSION', 'Documento sem versão atual.')
    if (cur.sha256 === hash) throw new AppError(409, 'DUPLICATE_VERSION', 'O ficheiro é idêntico à versão atual.')
    const rev = cur.revision + 1
    const k = key(ctx.tenantId, doc.project_id, doc.id, rev, hash)
    await deps.storage.put(k, file.bytes)
    await q.query(`UPDATE document_versions SET status='SUPERSEDED' WHERE document_id=$1 AND status='CURRENT'`, [doc.id])
    await q.query(
      `INSERT INTO document_versions (tenant_id, document_id, revision, filename, mime, size_bytes, sha256, storage_key, status, reason, uploaded_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'CURRENT',$9,$10)`,
      [ctx.tenantId, doc.id, rev, f.filename, f.mime, file.bytes.length, hash, k, reason, ctx.userId])
    await audit(q, ctx, { action: 'DOCUMENT_VERSION_PUBLISHED', entityType: 'Document', entityId: doc.id, projectId: doc.project_id,
      previous: { revision: cur.revision }, next: { revision: rev, sha256: hash }, reason })
    return { id: doc.id, currentRevision: rev, supersededRevision: cur.revision, sha256: hash }
  })
}

export async function getDocument(deps: DocDeps, ctx: Ctx, documentId: string) {
  const doc = await loadDoc(deps.db, ctx, documentId)
  await requireProject(deps.db, ctx, doc.project_id, 'project.read')
  const { rows } = await deps.db.query(
    `SELECT revision, filename, mime, size_bytes::int AS size_bytes, sha256, status, reason, uploaded_by, created_at
       FROM document_versions WHERE document_id=$1 AND tenant_id=$2 ORDER BY revision DESC`, [doc.id, ctx.tenantId])
  return { ...doc, versions: rows }
}

/** Authorization is re-checked at request time; integrity verified by hash before serving. */
export async function downloadVersion(deps: DocDeps, ctx: Ctx, documentId: string, revision: number) {
  const doc = await loadDoc(deps.db, ctx, documentId)
  await requireProject(deps.db, ctx, doc.project_id, 'project.read')
  const v = (await deps.db.query<{ filename: string; mime: string; sha256: string; storage_key: string }>(
    `SELECT filename, mime, sha256, storage_key FROM document_versions WHERE document_id=$1 AND tenant_id=$2 AND revision=$3`,
    [doc.id, ctx.tenantId, revision])).rows[0]
  if (!v) throw notFound('Versão')
  const bytes = await deps.storage.get(v.storage_key)
  if (sha256(bytes) !== v.sha256) throw new AppError(500, 'INTEGRITY_CHECK_FAILED', 'Falha de integridade do ficheiro.')
  await deps.db.tx((q) => audit(q, ctx, { action: 'DOCUMENT_DOWNLOADED', entityType: 'Document', entityId: doc.id,
    projectId: doc.project_id, next: { revision } }))
  return { ...v, bytes }
}

export async function listDocuments(deps: DocDeps, ctx: Ctx, projectId: string) {
  await requireProject(deps.db, ctx, projectId, 'project.read')
  const { rows } = await deps.db.query(
    `SELECT d.id, d.code, d.title, d.status, d.created_at,
            v.revision AS current_revision, v.filename, v.mime, v.size_bytes::int AS size_bytes, v.created_at AS updated_at
       FROM documents d
       JOIN document_versions v ON v.document_id = d.id AND v.status = 'CURRENT'
      WHERE d.project_id = $1 AND d.tenant_id = $2
      ORDER BY d.code`, [projectId, ctx.tenantId])
  return rows
}
