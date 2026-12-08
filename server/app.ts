import { Hono, type Context } from 'hono'
import { z } from 'zod'
import { randomUUID, timingSafeEqual } from 'node:crypto'
import type { Db } from './db/client.js'
import type { ObjectStorage } from './storage/storage.js'
import { verify } from './auth/token.js'
import type { Ctx, TenantRole } from './authz/policy.js'
import { AppError } from './http/errors.js'
import { createProject, listProjects, addProjectMember, listProjectMembers } from './modules/projects.js'
import { createRfi, listRfis, getRfi, transitionRfi, addRfiAttachment, RFI_ACTIONS } from './modules/rfis.js'
import { createLog, listLogs, getLog, updateLog, transitionLog, addLogPhoto, LOG_ACTIONS } from './modules/dailyLogs.js'
import { downloadAttachment } from './modules/attachments.js'
import { createInspection, listInspections, getInspection, recordItem, completeInspection, addInspectionEvidence,
  createNcr, listNcrs, getNcr, transitionNcr, addNcrEvidence, NCR_ACTIONS } from './modules/quality.js'
import { createDocument, publishVersion, getDocument, downloadVersion, listDocuments } from './modules/documents.js'
import { createBoqVersion, listBoqVersions, getBoqVersion, addBoqItem, updateBoqItem, removeBoqItem, approveBoqVersion,
  createMeasurement, listMeasurements, getMeasurement, setMeasurementLine, transitionMeasurement, M_ACTIONS } from './modules/boq.js'
import { costSummary, addEntry, reverseEntry, listEntries, addForecast, createChangeOrder, listChangeOrders, decideChangeOrder } from './modules/costs.js'
import { getSchedule, createActivity, updateActivity, addLink, removeLink, reportProgress, decideProgress, proposeBaseline, listBaselines, decideBaseline } from './modules/schedule.js'
import { inviteMember } from './modules/tenancy.js'
import { listAudit } from './modules/audit.js'
import { authService } from './modules/auth.js'
import { resetDemo } from './modules/demo.js'

export interface AppDeps { db: Db; storage: ObjectStorage; secret: string; maxUploadBytes?: number; cronSecret?: string }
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
  login: z.object({ email: z.string().trim().email().max(254), password: z.string().min(1).max(256), tenantId: z.string().uuid().optional() }),
  signup: z.object({ name: z.string().trim().min(2).max(200), email: z.string().trim().email().max(254),
    company: z.string().trim().min(2).max(200), password: z.string().min(8).max(256)
      .refine((p) => /[A-Za-z]/.test(p) && /[^A-Za-z]/.test(p), 'A senha precisa de letras e números ou símbolos.') }),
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

  const auth = authService(deps.db, deps.secret)
  const PUBLIC = ['/health', '/auth/login', '/auth/signup', '/auth/forgot', '/internal/demo-reset']
  const parse = async <T extends z.ZodTypeAny>(c: Context<Env>, s: T): Promise<z.infer<T>> =>
    s.parse(await c.req.json().catch(() => { throw new AppError(400, 'INVALID_JSON', 'JSON inválido.') }))
  const ip = (c: Context<Env>) => c.req.header('x-forwarded-for')?.split(',')[0].trim() || 'local'
  app.post('/auth/signup', async (c) => c.json(await auth.signup(await parse(c, S.signup)), 201))
  app.post('/auth/login', async (c) => c.json(await auth.login(await parse(c, S.login), ip(c), c.get('cid'))))
  // Password reset needs an approved e-mail sender (Class 3) — NÃO DISPONÍVEL. Generic answer, no enumeration.
  app.post('/auth/forgot', (c) => c.json({ accepted: true, delivery: 'NOT_CONFIGURED' }, 202))

  // Daily visitor-demo reset (Vercel Cron). Only with the configured cron secret; otherwise it does not exist.
  app.get('/internal/demo-reset', async (c) => {
    const want = deps.cronSecret
    const got = c.req.header('authorization') ?? ''
    const ok = !!want && want.length >= 32 && got.length === want.length + 7 &&
      timingSafeEqual(Buffer.from(got), Buffer.from('Bearer ' + want))
    if (!ok) throw new AppError(404, 'NOT_FOUND', 'Não encontrado.')
    const call = async (method: string, path: string, b: unknown, token: string) => {
      const r = await app.request('/api/v1' + path, { method, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
        body: b === undefined || b === null ? undefined : JSON.stringify(b) })
      return { status: r.status, json: await r.json().catch(() => null) }
    }
    const r = await resetDemo(deps.db, deps.secret, call)
    return c.json(r, r.ok ? 200 : 500)
  })

  // Authentication: tenant comes from the signed token AND a live membership row.
  app.use('*', async (c, next) => {
    if (PUBLIC.some((p) => c.req.path.endsWith(p))) return next()
    const h = c.req.header('authorization') ?? ''
    const claims = verify(h.startsWith('Bearer ') ? h.slice(7) : '', deps.secret)
    const m = (await deps.db.query<{ role: TenantRole }>(
      `SELECT role FROM memberships WHERE tenant_id::text=$1 AND user_id::text=$2 AND revoked_at IS NULL`, [claims.tid, claims.sub])).rows[0]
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

  app.get('/auth/me', async (c) => c.json(await auth.me(ctx(c).userId, ctx(c).tenantId)))
  app.get('/auth/tenants', async (c) => c.json({ data: await auth.tenants(ctx(c).userId) }))
  app.post('/auth/switch', async (c) => {
    const { tenantId } = await body(c, z.object({ tenantId: z.string().uuid() }))
    return c.json(await auth.switchTenant(ctx(c).userId, ctx(c).tenantId, tenantId, c.get('cid')))
  })
  app.get('/projects/:id/documents', async (c) => c.json({ data: await listDocuments(docs, ctx(c), c.req.param('id')) }))
  const rfiIn = z.object({
    subject: z.string().trim().min(3).max(200), question: z.string().trim().min(3).max(10000),
    discipline: z.string().trim().max(60).optional(), location: z.string().trim().max(120).optional(),
    dueAt: z.string().datetime({ offset: true }).optional(), assigneeId: z.string().uuid().optional(),
    impactSchedule: z.boolean().optional(), impactCost: z.boolean().optional(),
  })
  app.post('/projects/:id/rfis', async (c) => c.json(await createRfi(deps.db, ctx(c), c.req.param('id'), await body(c, rfiIn)), 201))
  app.get('/projects/:id/rfis', async (c) => c.json({ data: await listRfis(deps.db, ctx(c), c.req.param('id')) }))
  app.get('/rfis/:id', async (c) => c.json(await getRfi(deps.db, ctx(c), c.req.param('id'))))
  app.post('/rfis/:id/transitions', async (c) => {
    const b = await body(c, z.object({ action: z.enum(RFI_ACTIONS as [string, ...string[]]), text: z.string().max(10000).optional() }))
    return c.json(await transitionRfi(deps.db, ctx(c), c.req.param('id'), b.action as never, b.text))
  })
  const txt = (n: number) => z.string().trim().max(n).nullable().optional()
  const logFields = { weather: txt(300), workers: z.number().int().min(0).max(100000).nullable().optional(), equipment: txt(4000),
    activities: txt(10000), interruptions: txt(4000), incidents: txt(4000), observations: txt(10000) }
  const tz = z.string().refine((v) => { try { new Intl.DateTimeFormat('en', { timeZone: v }); return true } catch { return false } }, 'Fuso horário inválido.')
  const attMeta = z.object({ caption: z.string().trim().max(300).optional(), takenAt: z.string().datetime({ offset: true }).optional() })
  const attForm = async (c: Context<Env>) => { const { fields, upload } = await form(c); return { upload, meta: attMeta.parse({
    caption: fields.caption || undefined, takenAt: fields.takenAt || undefined }) } }
  app.post('/projects/:id/daily-logs', async (c) => c.json(await createLog(deps.db, ctx(c), c.req.param('id'),
    await body(c, z.object({ logDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), timezone: tz, ...logFields }))), 201))
  app.get('/projects/:id/daily-logs', async (c) => c.json({ data: await listLogs(deps.db, ctx(c), c.req.param('id')) }))
  app.get('/daily-logs/:id', async (c) => c.json(await getLog(deps.db, ctx(c), c.req.param('id'))))
  app.patch('/daily-logs/:id', async (c) => c.json(await updateLog(deps.db, ctx(c), c.req.param('id'), await body(c, z.object(logFields)))))
  app.post('/daily-logs/:id/transitions', async (c) => {
    const b = await body(c, z.object({ action: z.enum(LOG_ACTIONS as [string, ...string[]]), text: z.string().max(4000).optional() }))
    return c.json(await transitionLog(deps.db, ctx(c), c.req.param('id'), b.action as never, b.text))
  })
  app.post('/daily-logs/:id/attachments', async (c) => { const a = await attForm(c); return c.json(await addLogPhoto(docs, ctx(c), c.req.param('id'), a.upload, a.meta), 201) })
  app.post('/rfis/:id/attachments', async (c) => { const a = await attForm(c); return c.json(await addRfiAttachment(docs, ctx(c), c.req.param('id'), a.upload, a.meta), 201) })
  app.get('/attachments/:id/download', async (c) => {
    const a = await downloadAttachment(docs, ctx(c), c.req.param('id'))
    return new Response(Buffer.from(a.bytes), { headers: {
      'content-type': a.mime, 'content-disposition': `${c.req.query('inline') === '1' && a.mime.startsWith('image/') ? 'inline' : 'attachment'}; filename="${encodeURIComponent(a.filename)}"`,
      'x-content-type-options': 'nosniff', 'cache-control': 'private, no-store', 'x-content-sha256': a.sha256 } })
  })
  app.post('/projects/:id/inspections', async (c) => c.json(await createInspection(deps.db, ctx(c), c.req.param('id'), await body(c, z.object({
    title: z.string().trim().min(3).max(200), location: z.string().trim().max(120).optional(), discipline: z.string().trim().max(60).optional(),
    holdPoint: z.boolean().optional(), items: z.array(z.string().trim().min(2).max(500)).min(1).max(100) }))), 201))
  app.get('/projects/:id/inspections', async (c) => c.json({ data: await listInspections(deps.db, ctx(c), c.req.param('id')) }))
  app.get('/inspections/:id', async (c) => c.json(await getInspection(deps.db, ctx(c), c.req.param('id'))))
  app.patch('/inspections/:id/items/:itemId', async (c) => c.json(await recordItem(deps.db, ctx(c), c.req.param('id'), c.req.param('itemId'),
    await body(c, z.object({ result: z.enum(['PASS', 'FAIL', 'NA']), note: z.string().max(2000).optional() })))))
  app.post('/inspections/:id/complete', async (c) => c.json(await completeInspection(deps.db, ctx(c), c.req.param('id'))))
  app.post('/inspections/:id/attachments', async (c) => { const a = await attForm(c); return c.json(await addInspectionEvidence(docs, ctx(c), c.req.param('id'), a.upload, a.meta), 201) })
  app.post('/projects/:id/ncrs', async (c) => c.json(await createNcr(deps.db, ctx(c), c.req.param('id'), await body(c, z.object({
    title: z.string().trim().min(3).max(200), description: z.string().trim().min(3).max(10000), severity: z.enum(['MINOR', 'MAJOR', 'CRITICAL']),
    inspectionId: z.string().uuid().optional(), assigneeId: z.string().uuid().optional(), dueAt: z.string().datetime({ offset: true }).optional() }))), 201))
  app.get('/projects/:id/ncrs', async (c) => c.json({ data: await listNcrs(deps.db, ctx(c), c.req.param('id')) }))
  app.get('/ncrs/:id', async (c) => c.json(await getNcr(deps.db, ctx(c), c.req.param('id'))))
  app.post('/ncrs/:id/transitions', async (c) => {
    const b = await body(c, z.object({ action: z.enum(NCR_ACTIONS as [string, ...string[]]), text: z.string().max(10000).optional() }))
    return c.json(await transitionNcr(deps.db, ctx(c), c.req.param('id'), b.action as never, b.text))
  })
  app.post('/ncrs/:id/attachments', async (c) => { const a = await attForm(c); return c.json(await addNcrEvidence(docs, ctx(c), c.req.param('id'), a.upload, a.meta), 201) })
  // AGZ-S6: BoQ and measurements. Decimals travel as strings; never parsed into floats.
  const dec = z.string().regex(/^\d{1,14}(\.\d{1,4})?$/, 'Número decimal inválido (até 4 casas, ponto como separador).')
  const pct = z.string().regex(/^\d{1,3}(\.\d{1,2})?$/).refine((v) => Number(v.split('.')[0]) < 100 || /^100(\.0{1,2})?$/.test(v), 'Percentagem entre 0 e 100.')
  const str = (min: number, max: number) => z.string().trim().min(min).max(max)
  const item = { chapter: str(1, 120), description: str(2, 500), unit: str(1, 20), quantity: dec, unitPrice: dec }
  app.post('/projects/:id/boq', async (c) => c.json(await createBoqVersion(deps.db, ctx(c), c.req.param('id'),
    await body(c, z.object({ currency: z.enum(['MZN', 'USD', 'EUR', 'ZAR']).optional(), notes: z.string().max(2000).optional() }))), 201))
  app.get('/projects/:id/boq', async (c) => c.json({ data: await listBoqVersions(deps.db, ctx(c), c.req.param('id')) }))
  app.get('/boq/:id', async (c) => c.json(await getBoqVersion(deps.db, ctx(c), c.req.param('id'))))
  app.post('/boq/:id/items', async (c) => c.json(await addBoqItem(deps.db, ctx(c), c.req.param('id'), await body(c, z.object({ ...item, code: str(1, 40) }))), 201))
  app.patch('/boq/:id/items/:itemId', async (c) => c.json(await updateBoqItem(deps.db, ctx(c), c.req.param('id'), c.req.param('itemId'),
    await body(c, z.object(item).partial()))))
  app.delete('/boq/:id/items/:itemId', async (c) => c.json(await removeBoqItem(deps.db, ctx(c), c.req.param('id'), c.req.param('itemId'))))
  app.post('/boq/:id/approve', async (c) => c.json(await approveBoqVersion(deps.db, ctx(c), c.req.param('id'))))
  app.post('/projects/:id/measurements', async (c) => c.json(await createMeasurement(deps.db, ctx(c), c.req.param('id'), await body(c, z.object({
    periodStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), periodEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), timezone: tz, retentionPct: pct.optional() }))), 201))
  app.get('/projects/:id/measurements', async (c) => c.json({ data: await listMeasurements(deps.db, ctx(c), c.req.param('id')) }))
  app.get('/measurements/:id', async (c) => c.json(await getMeasurement(deps.db, ctx(c), c.req.param('id'))))
  app.put('/measurements/:id/lines/:itemId', async (c) => c.json(await setMeasurementLine(deps.db, ctx(c), c.req.param('id'), c.req.param('itemId'),
    await body(c, z.object({ quantity: dec, note: z.string().max(1000).optional() })))))
  app.post('/measurements/:id/transitions', async (c) => {
    const b = await body(c, z.object({ action: z.enum(M_ACTIONS as [string, ...string[]]), reason: z.string().max(2000).optional() }))
    return c.json(await transitionMeasurement(deps.db, ctx(c), c.req.param('id'), b.action as never, b.reason))
  })
  // AGZ-S7: costs (§6.5). Amounts are decimal strings with 2 places at most.
  const amt = z.string().regex(/^\d{1,16}(\.\d{1,2})?$/, 'Valor inválido (até 2 casas decimais, ponto como separador).')
  const cur3 = z.enum(['MZN', 'USD', 'EUR', 'ZAR'])
  app.get('/projects/:id/costs', async (c) => c.json(await costSummary(deps.db, ctx(c), c.req.param('id'))))
  app.get('/projects/:id/cost-entries', async (c) => c.json({ data: await listEntries(deps.db, ctx(c), c.req.param('id')) }))
  app.post('/projects/:id/cost-entries', async (c) => c.json(await addEntry(deps.db, ctx(c), c.req.param('id'), await body(c, z.object({
    kind: z.enum(['COMMITMENT', 'ACTUAL', 'PAYMENT']), amount: amt, currency: cur3, entryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), timezone: tz,
    description: str(2, 500), counterparty: z.string().max(200).optional(), reference: z.string().max(100).optional(), boqCode: z.string().max(40).optional() }))), 201))
  app.post('/cost-entries/:id/reverse', async (c) => c.json(await reverseEntry(deps.db, ctx(c), c.req.param('id'), (await body(c, z.object({ reason: str(3, 1000) }))).reason), 201))
  app.post('/projects/:id/cost-forecasts', async (c) => c.json(await addForecast(deps.db, ctx(c), c.req.param('id'),
    await body(c, z.object({ etc: amt, currency: cur3, basis: str(3, 2000) }))), 201))
  app.post('/projects/:id/change-orders', async (c) => c.json(await createChangeOrder(deps.db, ctx(c), c.req.param('id'), await body(c, z.object({
    title: str(3, 200), justification: str(3, 4000), amount: z.string().regex(/^-?\d{1,16}(\.\d{1,2})?$/).refine((v) => !/^-?0+(\.0+)?$/.test(v), 'Valor não pode ser zero.'), currency: cur3 }))), 201))
  app.get('/projects/:id/change-orders', async (c) => c.json({ data: await listChangeOrders(deps.db, ctx(c), c.req.param('id')) }))
  app.post('/change-orders/:id/decision', async (c) => {
    const b = await body(c, z.object({ decision: z.enum(['approve', 'reject']), reason: z.string().max(2000).optional() }))
    return c.json(await decideChangeOrder(deps.db, ctx(c), c.req.param('id'), b.decision, b.reason))
  })
  // AGZ-S8: schedule (§6.3)
  const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((v) => !Number.isNaN(Date.parse(v + 'T00:00:00Z')), 'Data inválida.')
  const qtz = (c: Context) => { const v = c.req.query('tz') ?? 'Africa/Maputo'; const r = tz.safeParse(v); if (!r.success) throw new AppError(422, 'VALIDATION_ERROR', 'Fuso horário inválido.'); return v }
  app.get('/projects/:id/schedule', async (c) => c.json(await getSchedule(deps.db, ctx(c), c.req.param('id'), qtz(c))))
  app.post('/projects/:id/activities', async (c) => c.json(await createActivity(deps.db, ctx(c), c.req.param('id'), await body(c, z.object({
    code: str(1, 40), name: str(2, 300), wbs: z.string().max(80).optional(), durationDays: z.number().int().min(0).max(3650), plannedStart: date.optional() }))), 201))
  app.patch('/activities/:id', async (c) => c.json(await updateActivity(deps.db, ctx(c), c.req.param('id'), await body(c, z.object({
    name: str(2, 300).optional(), wbs: z.string().max(80).nullable().optional(), durationDays: z.number().int().min(0).max(3650).optional(), plannedStart: date.nullable().optional() })))))
  app.post('/projects/:id/activity-links', async (c) => c.json(await addLink(deps.db, ctx(c), c.req.param('id'), await body(c, z.object({
    predId: z.string().uuid(), succId: z.string().uuid(), type: z.enum(['FS', 'SS', 'FF', 'SF']), lagDays: z.number().int().min(-365).max(365).default(0) }))), 201))
  app.delete('/activity-links/:id', async (c) => c.json(await removeLink(deps.db, ctx(c), c.req.param('id'))))
  app.post('/activities/:id/progress', async (c) => c.json(await reportProgress(deps.db, ctx(c), c.req.param('id'), await body(c, z.object({
    pct: z.string().regex(/^\d{1,3}(\.\d{1,2})?$/).refine((v) => Number(v) <= 100, 'Entre 0 e 100.'), actualStart: date.nullable().optional(), actualFinish: date.nullable().optional(), tz })))))
  app.post('/activities/:id/progress/decision', async (c) => {
    const b = await body(c, z.object({ decision: z.enum(['approve', 'return']), reason: z.string().max(2000).optional() }))
    return c.json(await decideProgress(deps.db, ctx(c), c.req.param('id'), b.decision, b.reason))
  })
  app.post('/projects/:id/baselines', async (c) => c.json(await proposeBaseline(deps.db, ctx(c), c.req.param('id'), (await body(c, z.object({ reason: str(3, 2000) }))).reason), 201))
  app.get('/projects/:id/baselines', async (c) => c.json({ data: await listBaselines(deps.db, ctx(c), c.req.param('id')) }))
  app.post('/baselines/:id/decision', async (c) => {
    const b = await body(c, z.object({ decision: z.enum(['approve', 'reject']), reason: z.string().max(2000).optional() }))
    return c.json(await decideBaseline(deps.db, ctx(c), c.req.param('id'), b.decision, b.reason))
  })
  app.get('/projects/:id/members', async (c) => c.json({ data: await listProjectMembers(deps.db, ctx(c), c.req.param('id')) }))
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
