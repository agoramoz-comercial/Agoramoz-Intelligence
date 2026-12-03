import type { Db, Q } from '../db/client.js'
import type { Ctx } from '../authz/policy.js'
import { requireProject, projectRole, isUuid } from '../authz/policy.js'
import { AppError, notFound } from '../http/errors.js'
import { audit } from './audit.js'

/**
 * AGZ-S8 — schedule (§6.3). Calendar days (no working calendar configured yet → stated in the response).
 * planned_* = CPM from current logic; baseline_* = approved immutable snapshot; forecast_* = CPM honouring actuals and
 * approved progress from the data date; actual_* = recorded by the field. Reported ≠ approved progress.
 */
export const NA = 'NÃO DISPONÍVEL'
export type LinkType = 'FS' | 'SS' | 'FF' | 'SF'
const DAY = 86_400_000
const toN = (d: string) => Math.round(Date.parse(d + 'T00:00:00Z') / DAY)
const toD = (n: number) => new Date(n * DAY).toISOString().slice(0, 10)
export const todayIn = (tz: string) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date())
const isPM = async (q: Q, ctx: Ctx, projectId: string) => { const r = await projectRole(q, ctx, projectId); return r === 'ADMIN' || r === 'PROJECT_MANAGER' }

type Act = { id: string; code: string; name: string; wbs: string | null; duration_days: number; planned_start: string | null; actual_start: string | null
  actual_finish: string | null; reported_pct: string; approved_pct: string; report_status: string; reported_by: string | null } & Record<string, unknown>
type Link = { id: string; pred_id: string; succ_id: string; type: LinkType; lag_days: number }

const ASEL = `SELECT a.id, a.project_id, a.code, a.name, a.wbs, a.duration_days, to_char(a.planned_start,'YYYY-MM-DD') AS planned_start,
  to_char(a.actual_start,'YYYY-MM-DD') AS actual_start, to_char(a.actual_finish,'YYYY-MM-DD') AS actual_finish, a.reported_pct, a.approved_pct,
  a.report_status, a.reported_by, ur.name AS reported_by_name, ua.name AS approved_by_name, a.reported_at, a.approved_at
  FROM activities a LEFT JOIN users ur ON ur.id = a.reported_by LEFT JOIN users ua ON ua.id = a.approved_by`

/** Critical path method. ES/EF are day offsets (EF exclusive). `fixed` pins ES/EF for activities with actuals (forecast mode). */
export function cpm(acts: Pick<Act, 'id' | 'duration_days' | 'planned_start'>[], links: Pick<Link, 'pred_id' | 'succ_id' | 'type' | 'lag_days'>[],
  start: number, opts: { fixedStart?: Map<string, number>; fixedFinish?: Map<string, number>; remaining?: Map<string, number>; notBefore?: number } = {}) {
  const dur = new Map(acts.map((a) => [a.id, opts.remaining?.get(a.id) ?? a.duration_days]))
  const preds = new Map<string, typeof links>(acts.map((a) => [a.id, []])), succs = new Map<string, typeof links>(acts.map((a) => [a.id, []]))
  for (const l of links) { preds.get(l.succ_id)?.push(l); succs.get(l.pred_id)?.push(l) }
  // topological order (links are validated acyclic on insert)
  const indeg = new Map(acts.map((a) => [a.id, preds.get(a.id)!.length])), order: string[] = []
  const queue = acts.filter((a) => !indeg.get(a.id)).map((a) => a.id)
  while (queue.length) { const id = queue.shift()!; order.push(id); for (const l of succs.get(id)!) { indeg.set(l.succ_id, indeg.get(l.succ_id)! - 1); if (!indeg.get(l.succ_id)) queue.push(l.succ_id) } }
  if (order.length !== acts.length) throw new AppError(422, 'CIRCULAR_DEPENDENCY', 'O cronograma tem dependências circulares.')
  const ES = new Map<string, number>(), EF = new Map<string, number>()
  const byId = new Map(acts.map((a) => [a.id, a]))
  for (const id of order) {
    const d = dur.get(id)!
    if (opts.fixedFinish?.has(id)) { const f = opts.fixedFinish.get(id)!; ES.set(id, opts.fixedStart?.get(id) ?? f - d); EF.set(id, f); continue }
    let es = byId.get(id)!.planned_start ? toN(byId.get(id)!.planned_start!) : start
    for (const l of preds.get(id)!) {
      const pe = ES.get(l.pred_id)!, pf = EF.get(l.pred_id)!
      es = Math.max(es, l.type === 'FS' ? pf + l.lag_days : l.type === 'SS' ? pe + l.lag_days : l.type === 'FF' ? pf + l.lag_days - d : pe + l.lag_days - d)
    }
    if (opts.fixedStart?.has(id)) es = opts.fixedStart.get(id)!
    else if (opts.notBefore !== undefined) es = Math.max(es, opts.notBefore)
    let ef = es + d
    if (opts.fixedStart?.has(id) && opts.notBefore !== undefined) ef = Math.max(opts.notBefore, es) + d // in progress: remaining from data date
    ES.set(id, es); EF.set(id, ef)
  }
  const finish = Math.max(start, ...order.map((id) => EF.get(id)!))
  const LF = new Map<string, number>(), LS = new Map<string, number>()
  for (const id of [...order].reverse()) {
    const d = EF.get(id)! - ES.get(id)!
    let lf = finish
    for (const l of succs.get(id)!) {
      const ss = LS.get(l.succ_id)!, sf = LF.get(l.succ_id)!
      lf = Math.min(lf, l.type === 'FS' ? ss - l.lag_days : l.type === 'SS' ? ss - l.lag_days + d : l.type === 'FF' ? sf - l.lag_days : sf - l.lag_days + d)
    }
    LF.set(id, lf); LS.set(id, lf - d)
  }
  return { ES, EF, LS, LF, finish }
}
/** Inclusive finish date for display: a milestone finishes on its start day. */
const finishDate = (es: number, ef: number) => toD(ef > es ? ef - 1 : es)

async function loadAll(q: Q, ctx: Ctx, projectId: string) {
  const acts = (await q.query<Act>(`${ASEL} WHERE a.project_id = $1 AND a.tenant_id = $2 ORDER BY a.code`, [projectId, ctx.tenantId])).rows
  const links = (await q.query<Link>(`SELECT id, pred_id, succ_id, type, lag_days FROM activity_links WHERE project_id = $1 AND tenant_id = $2`, [projectId, ctx.tenantId])).rows
  return { acts, links }
}
const projectStart = (acts: Act[]) => {
  const ds = acts.flatMap((a) => [a.planned_start, a.actual_start]).filter(Boolean) as string[]
  return ds.length ? Math.min(...ds.map(toN)) : null
}

export async function getSchedule(db: Db, ctx: Ctx, projectId: string, tz: string) {
  await requireProject(db, ctx, projectId, 'project.read')
  const { acts, links } = await loadAll(db, ctx, projectId)
  const dataDate = todayIn(tz), dn = toN(dataDate)
  const pm = await isPM(db, ctx, projectId), role = await projectRole(db, ctx, projectId)
  const canReport = pm || role === 'CONTRIBUTOR'
  const base = (await db.query<{ id: string; number: number; reason: string; project_start: string; project_finish: string; decided_at: string }>(
    `SELECT id, number, reason, to_char(project_start,'YYYY-MM-DD') AS project_start, to_char(project_finish,'YYYY-MM-DD') AS project_finish, decided_at
       FROM schedule_baselines WHERE project_id = $1 AND tenant_id = $2 AND status = 'APPROVED' ORDER BY number DESC LIMIT 1`, [projectId, ctx.tenantId])).rows[0]
  const bRows = base ? new Map((await db.query<{ activity_id: string; start_date: string; finish_date: string; duration_days: number }>(
    `SELECT activity_id, to_char(start_date,'YYYY-MM-DD') AS start_date, to_char(finish_date,'YYYY-MM-DD') AS finish_date, duration_days FROM baseline_activities WHERE baseline_id = $1`,
    [base.id])).rows.map((r) => [r.activity_id, r])) : new Map()
  const start = projectStart(acts)
  const notes = ['Calendário: dias corridos (calendário de trabalho NÃO DISPONÍVEL).']
  if (start === null) {
    if (acts.length) notes.push('Nenhuma atividade tem data de início: as datas planeadas são NÃO DISPONÍVEL.')
    return { dataDate, timezone: tz, activities: acts.map((a) => ({ ...a, planned_start: a.planned_start ?? NA })), links, baseline: base ?? null, summary: null, notes, canPlan: pm, canReport }
  }
  const P = cpm(acts, links, start)
  // forecast: actuals pinned; in-progress remaining = duration × (1 − approved%) from the data date; not started ≥ data date
  const fixedStart = new Map<string, number>(), fixedFinish = new Map<string, number>(), remaining = new Map<string, number>()
  for (const a of acts) {
    if (a.actual_start) fixedStart.set(a.id, toN(a.actual_start))
    if (a.actual_finish) fixedFinish.set(a.id, toN(a.actual_finish) + 1)
    else if (a.actual_start) remaining.set(a.id, Math.ceil(a.duration_days * (100 - Number(a.approved_pct)) / 100))
  }
  const F = cpm(acts, links, start, { fixedStart, fixedFinish, remaining, notBefore: dn })
  let wSum = 0, wPlan = 0, wRep = 0, wApp = 0
  const out = acts.map((a) => {
    const b = bRows.get(a.id), w = Math.max(a.duration_days, 1)
    wSum += w; wRep += w * Number(a.reported_pct); wApp += w * Number(a.approved_pct)
    if (b) { const bs = toN(b.start_date), d = Math.max(b.duration_days, 1); wPlan += w * Math.min(100, Math.max(0, ((dn - bs + 1) / d) * 100)) }
    const pf = finishDate(P.ES.get(a.id)!, P.EF.get(a.id)!), ff = finishDate(F.ES.get(a.id)!, F.EF.get(a.id)!)
    return {
      ...a, milestone: a.duration_days === 0,
      planned_start: toD(P.ES.get(a.id)!), planned_finish: pf, total_float: P.LS.get(a.id)! - P.ES.get(a.id)!, critical: P.LS.get(a.id) === P.ES.get(a.id),
      forecast_start: a.actual_start ?? toD(F.ES.get(a.id)!), forecast_finish: a.actual_finish ?? ff,
      baseline_start: b?.start_date ?? NA, baseline_finish: b?.finish_date ?? NA,
      finish_variance_days: b ? toN(b.finish_date) - toN(a.actual_finish ?? ff) : NA,
      canApprove: pm && a.report_status === 'REPORTED' && a.reported_by !== ctx.userId,
    }
  })
  const maxD = (xs: string[]) => xs.reduce((m, x) => (x > m ? x : m))
  const fFinish = maxD(out.map((a) => a.forecast_finish))
  const pct = (v: number) => (Math.round((v / wSum) * 100) / 100).toFixed(2)
  if (!base) notes.push('Sem baseline aprovada: progresso planeado e variação de prazo são NÃO DISPONÍVEL.')
  return {
    dataDate, timezone: tz, activities: out, links, baseline: base ?? null, notes, canPlan: pm, canReport,
    summary: {
      plannedStart: toD(start), plannedFinish: maxD(out.map((a) => a.planned_finish)), forecastFinish: fFinish,
      baselineFinish: base?.project_finish ?? NA, finishVarianceDays: base ? toN(base.project_finish) - toN(fFinish) : NA,
      progressPlanned: base ? pct(wPlan) : NA, progressReported: pct(wRep), progressApproved: pct(wApp),
      criticalPath: out.filter((a) => a.critical).map((a) => a.code),
    },
  }
}

/* ───────────── Activities and links ───────────── */
export async function createActivity(db: Db, ctx: Ctx, projectId: string, a: { code: string; name: string; wbs?: string; durationDays: number; plannedStart?: string }) {
  return db.tx(async (q) => {
    await requireProject(q, ctx, projectId, 'schedule.write')
    if ((await q.query(`SELECT 1 FROM activities WHERE project_id = $1 AND code = $2`, [projectId, a.code])).rows.length)
      throw new AppError(409, 'ACTIVITY_CODE_EXISTS', `O código ${a.code} já existe neste projeto.`)
    const [r] = (await q.query<{ id: string }>(
      `INSERT INTO activities (tenant_id, project_id, code, name, wbs, duration_days, planned_start, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id, code`,
      [ctx.tenantId, projectId, a.code, a.name, a.wbs ?? null, a.durationDays, a.plannedStart ?? null, ctx.userId])).rows
    await audit(q, ctx, { action: 'ACTIVITY_CREATED', entityType: 'Activity', entityId: r.id, projectId, next: a })
    return r
  })
}

async function loadAct(q: Q, ctx: Ctx, id: string, lock = false) {
  if (!isUuid(id)) throw notFound('Atividade')
  const a = (await q.query<Act & { project_id: string }>(`${ASEL} WHERE a.id = $1 AND a.tenant_id = $2${lock ? ' FOR UPDATE OF a' : ''}`, [id, ctx.tenantId])).rows[0]
  if (!a) throw notFound('Atividade')
  await requireProject(q, ctx, a.project_id, 'project.read')
  return a
}

export async function updateActivity(db: Db, ctx: Ctx, id: string, p: { name?: string; wbs?: string | null; durationDays?: number; plannedStart?: string | null }) {
  return db.tx(async (q) => {
    const a = await loadAct(q, ctx, id, true)
    await requireProject(q, ctx, a.project_id, 'schedule.write')
    const map: Record<string, string> = { name: 'name', wbs: 'wbs', durationDays: 'duration_days', plannedStart: 'planned_start' }
    const sets: string[] = [], params: unknown[] = []
    for (const [k, col] of Object.entries(map)) { const v = p[k as keyof typeof p]; if (v !== undefined) { params.push(v); sets.push(`${col} = $${params.length}`) } }
    if (!sets.length) throw new AppError(422, 'NOTHING_TO_UPDATE', 'Nada para alterar.')
    params.push(id)
    await q.query(`UPDATE activities SET ${sets.join(', ')}, updated_at = now() WHERE id = $${params.length}`, params)
    await audit(q, ctx, { action: 'ACTIVITY_UPDATED', entityType: 'Activity', entityId: id, projectId: a.project_id,
      previous: { name: a.name, wbs: a.wbs, durationDays: a.duration_days, plannedStart: a.planned_start }, next: p })
    return { id }
  })
}

export async function addLink(db: Db, ctx: Ctx, projectId: string, l: { predId: string; succId: string; type: LinkType; lagDays: number }) {
  return db.tx(async (q) => {
    await requireProject(q, ctx, projectId, 'schedule.write')
    await q.query(`SELECT id FROM projects WHERE id = $1 AND tenant_id = $2 FOR UPDATE`, [projectId, ctx.tenantId])
    if (l.predId === l.succId) throw new AppError(422, 'CIRCULAR_DEPENDENCY', 'Uma atividade não pode depender de si própria.')
    const both = await q.query(`SELECT id FROM activities WHERE id = ANY($1::uuid[]) AND project_id = $2 AND tenant_id = $3`, [[l.predId, l.succId], projectId, ctx.tenantId])
    if (both.rows.length !== 2) throw new AppError(422, 'INVALID_ACTIVITY', 'As atividades têm de pertencer a este projeto.')
    // cycle: does succ already reach pred?
    const cyc = await q.query(
      `WITH RECURSIVE r(id) AS (SELECT $1::uuid UNION SELECT l.succ_id FROM activity_links l JOIN r ON l.pred_id = r.id WHERE l.project_id = $3)
       SELECT 1 FROM r WHERE id = $2 LIMIT 1`, [l.succId, l.predId, projectId])
    if (cyc.rows.length) throw new AppError(422, 'CIRCULAR_DEPENDENCY', 'Esta ligação criaria uma dependência circular.')
    if ((await q.query(`SELECT 1 FROM activity_links WHERE pred_id = $1 AND succ_id = $2`, [l.predId, l.succId])).rows.length)
      throw new AppError(409, 'LINK_EXISTS', 'Esta ligação já existe.')
    const [r] = (await q.query<{ id: string }>(
      `INSERT INTO activity_links (tenant_id, project_id, pred_id, succ_id, type, lag_days, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [ctx.tenantId, projectId, l.predId, l.succId, l.type, l.lagDays, ctx.userId])).rows
    await audit(q, ctx, { action: 'ACTIVITY_LINK_ADDED', entityType: 'ActivityLink', entityId: r.id, projectId, next: l })
    return r
  })
}

export async function removeLink(db: Db, ctx: Ctx, id: string) {
  return db.tx(async (q) => {
    if (!isUuid(id)) throw notFound('Ligação')
    const l = (await q.query<Link & { project_id: string }>(`SELECT * FROM activity_links WHERE id = $1 AND tenant_id = $2`, [id, ctx.tenantId])).rows[0]
    if (!l) throw notFound('Ligação')
    await requireProject(q, ctx, l.project_id, 'schedule.write')
    await q.query(`DELETE FROM activity_links WHERE id = $1`, [id])
    await audit(q, ctx, { action: 'ACTIVITY_LINK_REMOVED', entityType: 'ActivityLink', entityId: id, projectId: l.project_id, previous: l })
    return { ok: true }
  })
}

/* ───────────── Progress: reported by the field, approved by an independent PM ───────────── */
export async function reportProgress(db: Db, ctx: Ctx, id: string, p: { pct: string; actualStart?: string | null; actualFinish?: string | null; tz: string }) {
  return db.tx(async (q) => {
    const a = await loadAct(q, ctx, id, true)
    await requireProject(q, ctx, a.project_id, 'progress.report')
    const as = p.actualStart === undefined ? a.actual_start : p.actualStart, af = p.actualFinish === undefined ? a.actual_finish : p.actualFinish
    const pct = Number(p.pct), today = todayIn(p.tz)
    if (pct > 0 && !as) throw new AppError(422, 'ACTUAL_START_REQUIRED', 'Progresso acima de 0 % exige data de início real.')
    if (pct === 100 && !af) throw new AppError(422, 'ACTUAL_FINISH_REQUIRED', 'Uma atividade a 100 % exige data de conclusão real.')
    if (af && pct !== 100) throw new AppError(422, 'INCONSISTENT_PROGRESS', 'Uma atividade concluída tem de estar a 100 %.')
    if (af && as && af < as) throw new AppError(422, 'INCONSISTENT_DATES', 'A conclusão real é anterior ao início real.')
    if ((as && as > today) || (af && af > today)) throw new AppError(422, 'FUTURE_ACTUAL', 'Datas reais não podem estar no futuro.')
    await q.query(`UPDATE activities SET reported_pct = $2, actual_start = $3, actual_finish = $4, report_status = 'REPORTED', reported_by = $5, reported_at = now(), updated_at = now() WHERE id = $1`,
      [id, p.pct, as, af, ctx.userId])
    await audit(q, ctx, { action: 'PROGRESS_REPORTED', entityType: 'Activity', entityId: id, projectId: a.project_id,
      previous: { reportedPct: a.reported_pct, actualStart: a.actual_start, actualFinish: a.actual_finish }, next: { reportedPct: p.pct, actualStart: as, actualFinish: af } })
    return { id, report_status: 'REPORTED' }
  })
}

export async function decideProgress(db: Db, ctx: Ctx, id: string, decision: 'approve' | 'return', reason?: string) {
  return db.tx(async (q) => {
    const a = await loadAct(q, ctx, id, true)
    if (!(await isPM(q, ctx, a.project_id))) throw new AppError(403, 'FORBIDDEN', 'Só um gestor de projeto aprova progresso.')
    if (a.report_status !== 'REPORTED') throw new AppError(409, 'INVALID_TRANSITION', 'Não há progresso reportado por aprovar.')
    if (a.reported_by === ctx.userId) throw new AppError(403, 'SEGREGATION_OF_DUTIES', 'Quem reportou o progresso não o pode aprovar.')
    if (decision === 'return' && !reason?.trim()) throw new AppError(422, 'REASON_REQUIRED', 'Indique o motivo da devolução.')
    if (decision === 'approve') await q.query(`UPDATE activities SET approved_pct = reported_pct, report_status = 'APPROVED', approved_by = $2, approved_at = now(), updated_at = now() WHERE id = $1`, [id, ctx.userId])
    else await q.query(`UPDATE activities SET report_status = 'RETURNED', updated_at = now() WHERE id = $1`, [id])
    await audit(q, ctx, { action: decision === 'approve' ? 'PROGRESS_APPROVED' : 'PROGRESS_RETURNED', entityType: 'Activity', entityId: id, projectId: a.project_id,
      previous: { approvedPct: a.approved_pct }, next: { approvedPct: decision === 'approve' ? a.reported_pct : a.approved_pct }, reason: reason ?? null })
    return { id, report_status: decision === 'approve' ? 'APPROVED' : 'RETURNED' }
  })
}

/* ───────────── Baselines: immutable snapshots, reason + independent approval ───────────── */
export async function proposeBaseline(db: Db, ctx: Ctx, projectId: string, reason: string) {
  return db.tx(async (q) => {
    await requireProject(q, ctx, projectId, 'schedule.write')
    await q.query(`SELECT id FROM projects WHERE id = $1 AND tenant_id = $2 FOR UPDATE`, [projectId, ctx.tenantId])
    if ((await q.query(`SELECT 1 FROM schedule_baselines WHERE project_id = $1 AND tenant_id = $2 AND status = 'PROPOSED'`, [projectId, ctx.tenantId])).rows.length)
      throw new AppError(409, 'BASELINE_PENDING', 'Já existe uma baseline proposta por decidir.')
    const { acts, links } = await loadAll(q, ctx, projectId)
    if (!acts.length) throw new AppError(422, 'SCHEDULE_EMPTY', 'O cronograma não tem atividades.')
    const start = projectStart(acts)
    if (start === null) throw new AppError(422, 'INCONSISTENT_SCHEDULE', 'Nenhuma atividade tem data de início: não é possível publicar.')
    const P = cpm(acts, links, start)
    const finish = acts.map((a) => finishDate(P.ES.get(a.id)!, P.EF.get(a.id)!)).reduce((m, x) => (x > m ? x : m))
    const n = (await q.query<{ n: number }>(`SELECT COALESCE(max(number), 0) + 1 AS n FROM schedule_baselines WHERE project_id = $1 AND tenant_id = $2`, [projectId, ctx.tenantId])).rows[0].n
    const [b] = (await q.query<{ id: string }>(
      `INSERT INTO schedule_baselines (tenant_id, project_id, number, reason, project_start, project_finish, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id, number, status`,
      [ctx.tenantId, projectId, n, reason, toD(start), finish, ctx.userId])).rows
    for (const a of acts) await q.query(
      `INSERT INTO baseline_activities (baseline_id, tenant_id, activity_id, code, duration_days, start_date, finish_date) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [b.id, ctx.tenantId, a.id, a.code, a.duration_days, toD(P.ES.get(a.id)!), finishDate(P.ES.get(a.id)!, P.EF.get(a.id)!)])
    await audit(q, ctx, { action: 'BASELINE_PROPOSED', entityType: 'ScheduleBaseline', entityId: b.id, projectId, next: { number: n, finish }, reason })
    return b
  })
}

export async function listBaselines(db: Db, ctx: Ctx, projectId: string) {
  await requireProject(db, ctx, projectId, 'project.read')
  const pm = await isPM(db, ctx, projectId)
  const rows = (await db.query<{ status: string; created_by: string }>(
    `SELECT b.id, b.number, b.reason, b.status, to_char(b.project_start,'YYYY-MM-DD') AS project_start, to_char(b.project_finish,'YYYY-MM-DD') AS project_finish,
       b.decision_reason, b.created_by, uc.name AS created_by_name, ud.name AS decided_by_name, b.decided_at, b.created_at
     FROM schedule_baselines b JOIN users uc ON uc.id = b.created_by LEFT JOIN users ud ON ud.id = b.decided_by
     WHERE b.project_id = $1 AND b.tenant_id = $2 ORDER BY b.number DESC`, [projectId, ctx.tenantId])).rows
  return rows.map((r) => ({ ...r, canDecide: r.status === 'PROPOSED' && pm && r.created_by !== ctx.userId }))
}

export async function decideBaseline(db: Db, ctx: Ctx, id: string, decision: 'approve' | 'reject', reason?: string) {
  return db.tx(async (q) => {
    if (!isUuid(id)) throw notFound('Baseline')
    const b = (await q.query<{ id: string; project_id: string; status: string; created_by: string; number: number }>(
      `SELECT id, project_id, status, created_by, number FROM schedule_baselines WHERE id = $1 AND tenant_id = $2 FOR UPDATE`, [id, ctx.tenantId])).rows[0]
    if (!b) throw notFound('Baseline')
    await requireProject(q, ctx, b.project_id, 'project.read')
    if (!(await isPM(q, ctx, b.project_id))) throw new AppError(403, 'FORBIDDEN', 'Só um gestor de projeto decide baselines.')
    if (b.status !== 'PROPOSED') throw new AppError(409, 'INVALID_TRANSITION', 'Esta baseline já foi decidida.')
    if (b.created_by === ctx.userId) throw new AppError(403, 'SEGREGATION_OF_DUTIES', 'Quem propôs a baseline não a pode aprovar.')
    if (decision === 'reject' && !reason?.trim()) throw new AppError(422, 'REASON_REQUIRED', 'Indique o motivo da rejeição.')
    const status = decision === 'approve' ? 'APPROVED' : 'REJECTED'
    await q.query(`UPDATE schedule_baselines SET status = $2, decision_reason = $3, decided_by = $4, decided_at = now() WHERE id = $1`, [id, status, reason ?? null, ctx.userId])
    await audit(q, ctx, { action: `BASELINE_${status}`, entityType: 'ScheduleBaseline', entityId: id, projectId: b.project_id, previous: { status: 'PROPOSED' }, next: { status }, reason: reason ?? null })
    return { id, status }
  })
}
