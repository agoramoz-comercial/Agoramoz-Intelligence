import { Hono, type Context } from 'hono'
import { z } from 'zod'
import { randomUUID } from 'node:crypto'
import type { Db } from './db/client'
import type { ObjectStorage } from './storage/storage'
import { verify } from './auth/token'
import type { Ctx, TenantRole } from './authz/policy'
import { AppError } from './http/errors'
import { createProject, listProjects, addProjectMember } from './modules/projects'
import { createDocument, publishVersion, getDocument, downloadVersion } from './modules/documents'
import { inviteMember } from './modules/tenancy'
import { listAudit } from './modules/audit'

export interface AppDeps { db: Db; storage: ObjectStorage; secret: string; maxUploadBytes?: number }
type Env = { Variables: { ctx: Ctx; cid: string } }

const code = z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9-]{1,31}$/)
// zod objects strip unknown keys → a forged tenant_id in the body is ignored by construction.
const S = {
  project: z.object({ code, name: z.string().trim().min(2).max(200) }),
  member: z.object({ userId: z.string().uuid(), role: z.enum(['PROJECT_MANAGER', 'DOCUMENT_CONTROLLER', 'CONTRIBUTOR', 'READ_ONLY']) }),
  invite: z.object({ email: z.string().email(), name: z.string().trim().min(1).max(200),
    role: z.enum(['TENANT_OWNER', 'TENANT_ADMIN', 'MEMBER', 'AUDITOR']) }),
  docMeta: z.object({ code, title: z.string().trim().min(2).max(300) }),
  version: z.object({ reason: z.string().trim().min(3).max(1000) }),
}

export function createApp(deps: AppDeps) {
  const docs = { db: deps.db, storage: deps.storage, maxBytes: deps.maxUploadBytes ?? 50 * 1024 * 1024 }
  const app = new Hono<Env>().basePath('/api/v1')

  app.use('*', async (c, next) => {
    const cid = c.req.header('x-correlation-id')?.slice(0, 64) || randomUUID()
    c.set('cid', cid)
    c.header('x-correlation-id', cid)
    await next()
  })

  app.onError((err, c) => {
    const cid = c.get('cid')
    if (err instanceof AppError)
      return c.json({ error: { code: err.code, message: err.message, details: err.details, correlationId: cid,
        actionRequired: err.actionRequired } }, err.status)
    if (err instanceof z.ZodError)
      return c.json({ error: { code: 'VALIDATION_FAILED', message: 'Dados inválidos.',
        details: { issues: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) }, correlationId: cid } }, 422)
    console.error(JSON.stringify({ level: 'error', cid, name: err.name, msg: err.message })) // no stack/content to clients
    return c.json({ error: { code: 'INTERNAL', message: 'Erro interno.', correlationId: cid } }, 500)
  })

  app.get('/health', (c) => c.json({ ok: true }))

  // Authentication: tenant comes from the signed token AND a live membership row.
  app.use('*', async (c, next) => {
    if (c.req.path.endsWith('/health')) return next()
    const h = c.req.header('authorization') ?? ''
    const claims = verify(h.startsWith('Bearer ') ? h.slice(7) : '', deps.secret)
    const m = (await deps.db.query<{ role: TenantRole }>(
      `SELECT role FROM memberships WHERE tenant_id::text=$1 AND user_id::text=$2`, [claims.tid, claims.sub])).rows[0]
    if (!m) throw new AppError(401, 'UNAUTHENTICATED', 'Sessão inválida ou expirada.')
    c.set('ctx', { userId: claims.sub, tenantId: claims.tid, tenantRole: m.role, correlationId: c.get('cid') })
    await next()
  })

  const ctx = (c: Context<Env>) => c.get('ctx')
  const body = async <T extends z.ZodTypeAny>(c: Context<Env>, s: T): Promise<z.infer<T>> =>
    s.parse(await c.req.json().catch(() => { throw new AppError(400, 'INVALID_JSON', 'JSON inválido.') }))
  const form = async (c: Context<Env>) => {
    const f = await c.req.parseBody()
    const file = f.file
    if (!(file instanceof File)) throw new AppError(422, 'FILE_REQUIRED', 'Campo "file" obrigatório.')
    return { fields: f as Record<string, unknown>, upload: { filename: file.name, bytes: new Uint8Array(await file.arrayBuffer()) } }
  }

  app.post('/tenant/members', async (c) => c.json(await inviteMember(deps.db, ctx(c), await body(c, S.invite)), 201))
  app.post('/projects', async (c) => c.json(await createProject(deps.db, ctx(c), await body(c, S.project)), 201))
  app.get('/projects', async (c) => c.json({ data: await listProjects(deps.db, ctx(c)) }))
  app.post('/projects/:id/members', async (c) =>
    c.json(await addProjectMember(deps.db, ctx(c), c.req.param('id'), await body(c, S.member)), 201))
  app.post('/projects/:id/documents', async (c) => {
    const { fields, upload } = await form(c)
    return c.json(await createDocument(docs, ctx(c), c.req.param('id'), S.docMeta.parse(fields), upload), 201)
  })
  app.post('/documents/:id/versions', async (c) => {
    const { fields, upload } = await form(c)
    return c.json(await publishVersion(docs, ctx(c), c.req.param('id'), upload, S.version.parse(fields).reason), 201)
  })
  app.get('/documents/:id', async (c) => c.json(await getDocument(docs, ctx(c), c.req.param('id'))))
  app.get('/documents/:id/versions/:rev/download', async (c) => {
    const rev = Number(c.req.param('rev'))
    if (!Number.isInteger(rev) || rev < 1) throw new AppError(422, 'INVALID_REVISION', 'Revisão inválida.')
    const v = await downloadVersion(docs, ctx(c), c.req.param('id'), rev)
    return new Response(Buffer.from(v.bytes), { headers: {
      'content-type': v.mime, 'content-disposition': `attachment; filename="${encodeURIComponent(v.filename)}"`,
      'x-content-type-options': 'nosniff', 'cache-control': 'private, no-store', 'x-content-sha256': v.sha256 } })
  })
  app.get('/audit', async (c) => c.json({ data: await listAudit(deps.db, ctx(c), c.req.query('projectId') || undefined) }))

  return app
}
