import { beforeAll, describe, expect, it } from 'vitest'
import { setup } from './helpers'
import { cpm, todayIn } from '../modules/schedule'

const TZ = 'Africa/Maputo'
const T = todayIn(TZ)
const d = (n: number) => new Date(Date.parse(T + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10)

let t: Awaited<ReturnType<typeof setup>>
let p: string, tEng: string, tRO: string, tPM2: string
const id: Record<string, string> = {}

beforeAll(async () => {
  t = await setup()
  p = (await t.call(t.tokA, 'POST', '/projects', { code: 'OBR-PL', name: 'Obra Plano' })).json.id
  const inv = async (email: string) => (await t.call(t.tokA, 'POST', '/tenant/members', { email, name: email, role: 'MEMBER' })).json.userId
  const eng = await inv('eng@s.mz'), ro = await inv('ro@s.mz'), pm2 = await inv('pm2@s.mz')
  await t.call(t.tokA, 'POST', `/projects/${p}/members`, { userId: eng, role: 'CONTRIBUTOR' })
  await t.call(t.tokA, 'POST', `/projects/${p}/members`, { userId: ro, role: 'READ_ONLY' })
  await t.call(t.tokA, 'POST', `/projects/${p}/members`, { userId: pm2, role: 'PROJECT_MANAGER' })
  tEng = t.tok(eng, t.A.tenantId); tRO = t.tok(ro, t.A.tenantId); tPM2 = t.tok(pm2, t.A.tenantId)
})
const sched = async (tk = tRO) => (await t.call(tk, 'GET', `/projects/${p}/schedule?tz=${TZ}`)).json
const act = (s: { activities: { code: string }[] }, code: string) => s.activities.find((a) => a.code === code) as Record<string, unknown>

describe('AGZ-S8 CPM engine', () => {
  it('FS/SS/FF/SF with lags, float and critical path', () => {
    const acts = [{ id: 'a', duration_days: 4, planned_start: null }, { id: 'b', duration_days: 3, planned_start: null }, { id: 'c', duration_days: 2, planned_start: null },
      { id: 'e', duration_days: 5, planned_start: null }]
    const r = cpm(acts, [{ pred_id: 'a', succ_id: 'b', type: 'FS', lag_days: 1 }, { pred_id: 'a', succ_id: 'c', type: 'SS', lag_days: 1 },
      { pred_id: 'b', succ_id: 'e', type: 'FF', lag_days: 0 }], 0)
    expect([r.ES.get('b'), r.EF.get('b'), r.ES.get('c'), r.ES.get('e'), r.EF.get('e'), r.finish]).toEqual([5, 8, 1, 3, 8, 8])
    expect(['a', 'b', 'c', 'e'].map((k) => r.LS.get(k)! - r.ES.get(k)!)).toEqual([0, 0, 5, 0])
    expect(() => cpm(acts.slice(0, 2), [{ pred_id: 'a', succ_id: 'b', type: 'FS', lag_days: 0 }, { pred_id: 'b', succ_id: 'a', type: 'FS', lag_days: 0 }], 0)).toThrow(/circulares/)
  })
})

describe('AGZ-S8 schedule', () => {
  it('activities, links, cycle refusal and planned dates (calendar days)', async () => {
    expect((await t.call(tEng, 'POST', `/projects/${p}/activities`, { code: 'X', name: 'Xx', durationDays: 1 })).status).toBe(403)
    const mk = async (code: string, durationDays: number, plannedStart?: string) =>
      (id[code] = (await t.call(t.tokA, 'POST', `/projects/${p}/activities`, { code, name: `Atividade ${code}`, durationDays, plannedStart })).json.id)
    await mk('A', 10, d(-20)); await mk('B', 5); await mk('C', 3); await mk('M', 0)
    expect((await t.call(t.tokA, 'POST', `/projects/${p}/activities`, { code: 'A', name: 'Dup', durationDays: 1 })).status).toBe(409)
    const link = (a: string, b: string, type = 'FS', lagDays = 0) => t.call(t.tokA, 'POST', `/projects/${p}/activity-links`, { predId: id[a], succId: id[b], type, lagDays })
    expect((await link('A', 'B')).status).toBe(201); await link('A', 'C', 'SS', 2); await link('B', 'M')
    expect((await link('M', 'A')).json.error.code).toBe('CIRCULAR_DEPENDENCY')
    expect((await link('A', 'A')).json.error.code).toBe('CIRCULAR_DEPENDENCY')
    expect((await link('A', 'B')).status).toBe(409)
    const s = await sched()
    expect([act(s, 'A').planned_finish, act(s, 'B').planned_start, act(s, 'B').planned_finish, act(s, 'C').planned_start, act(s, 'M').planned_start, act(s, 'M').milestone])
      .toEqual([d(-11), d(-10), d(-6), d(-18), d(-5), true])
    expect([act(s, 'C').total_float, s.summary.criticalPath, s.summary.plannedFinish]).toEqual([10, ['A', 'B', 'M'], d(-5)])
    expect([s.summary.progressPlanned, s.summary.finishVarianceDays, s.baseline]).toEqual(['NÃO DISPONÍVEL', 'NÃO DISPONÍVEL', null])
  })
  it('baseline: needs reason, independent approval; snapshot is immutable', async () => {
    expect((await t.call(t.tokA, 'POST', `/projects/${p}/baselines`, { reason: '' })).status).toBe(422)
    const b = (await t.call(t.tokA, 'POST', `/projects/${p}/baselines`, { reason: 'Plano contratual' })).json
    expect([b.number, b.status]).toEqual([1, 'PROPOSED'])
    expect((await t.call(tPM2, 'POST', `/projects/${p}/baselines`, { reason: 'Outra' })).json.error.code).toBe('BASELINE_PENDING')
    expect((await t.call(t.tokA, 'POST', `/baselines/${b.id}/decision`, { decision: 'approve' })).json.error.code).toBe('SEGREGATION_OF_DUTIES')
    expect((await t.call(tEng, 'POST', `/baselines/${b.id}/decision`, { decision: 'approve' })).status).toBe(403)
    expect((await t.call(tPM2, 'POST', `/baselines/${b.id}/decision`, { decision: 'approve' })).json.status).toBe('APPROVED')
    await expect(t.db.query(`UPDATE baseline_activities SET finish_date = now() WHERE baseline_id = $1`, [b.id])).rejects.toThrow(/immutable/)
    await t.call(t.tokA, 'PATCH', `/activities/${id.B}`, { durationDays: 7 }) // logic changes; baseline stays put
    const s = await sched()
    expect([act(s, 'B').baseline_finish, act(s, 'B').planned_finish, s.summary.baselineFinish]).toEqual([d(-6), d(-4), d(-5)])
    await t.call(t.tokA, 'PATCH', `/activities/${id.B}`, { durationDays: 5 })
  })
  it('progress: rules for actuals; reported ≠ approved; reporter cannot approve; forecast and variance', async () => {
    const rep = (tk: string, aid: string, body: Record<string, unknown>) => t.call(tk, 'POST', `/activities/${aid}/progress`, { tz: TZ, ...body })
    expect((await rep(tRO, id.A, { pct: '10', actualStart: d(-20) })).status).toBe(403)
    expect((await rep(tEng, id.A, { pct: '10' })).json.error.code).toBe('ACTUAL_START_REQUIRED')
    expect((await rep(tEng, id.A, { pct: '100', actualStart: d(-20) })).json.error.code).toBe('ACTUAL_FINISH_REQUIRED')
    expect((await rep(tEng, id.A, { pct: '60', actualStart: d(-20), actualFinish: d(-8) })).json.error.code).toBe('INCONSISTENT_PROGRESS')
    expect((await rep(tEng, id.A, { pct: '100', actualStart: d(-20), actualFinish: d(1) })).json.error.code).toBe('FUTURE_ACTUAL')
    expect((await rep(tEng, id.A, { pct: '100', actualStart: d(-8), actualFinish: d(-9) })).json.error.code).toBe('INCONSISTENT_DATES')
    expect((await rep(tEng, id.A, { pct: '100', actualStart: d(-20), actualFinish: d(-8) })).json.report_status).toBe('REPORTED')
    let s = await sched()
    expect([s.summary.progressReported, s.summary.progressApproved]).toEqual(['52.63', '0.00'])
    expect((await t.call(tEng, 'POST', `/activities/${id.A}/progress/decision`, { decision: 'approve' })).status).toBe(403)
    expect((await t.call(t.tokA, 'POST', `/activities/${id.A}/progress/decision`, { decision: 'return' })).status).toBe(422)
    expect(act(await sched(t.tokA), 'A').canApprove).toBe(true)
    expect((await t.call(t.tokA, 'POST', `/activities/${id.A}/progress/decision`, { decision: 'approve' })).json.report_status).toBe('APPROVED')
    expect((await t.call(t.tokA, 'POST', `/activities/${id.A}/progress/decision`, { decision: 'approve' })).status).toBe(409)
    // PM reporting own progress cannot approve it
    await rep(t.tokA, id.C, { pct: '50', actualStart: d(-18) })
    expect((await t.call(t.tokA, 'POST', `/activities/${id.C}/progress/decision`, { decision: 'approve' })).json.error.code).toBe('SEGREGATION_OF_DUTIES')
    s = await sched()
    expect([s.summary.progressApproved, s.summary.progressPlanned]).toEqual(['52.63', '100.00'])
    // A finished 3 days late; B cannot start before today → B forecast T..T+4, M at T+5; baseline finish T-5 → −10 days
    expect([act(s, 'B').forecast_start, act(s, 'B').forecast_finish, act(s, 'M').forecast_finish, s.summary.forecastFinish, s.summary.finishVarianceDays])
      .toEqual([T, d(4), d(5), d(5), -10])
    expect(act(s, 'A').finish_variance_days).toBe(-3)
    const ev = await t.db.query<{ action: string }>(`SELECT action FROM audit_events WHERE entity_id = $1 ORDER BY created_at`, [id.A])
    expect(ev.rows.map((x) => x.action)).toEqual(['ACTIVITY_CREATED', 'PROGRESS_REPORTED', 'PROGRESS_APPROVED'])
  })
  it('isolation: other tenant / non-member 404; cross-project link refused', async () => {
    const out = (await t.call(t.tokA, 'POST', '/tenant/members', { email: 'out@s.mz', name: 'Out', role: 'MEMBER' })).json.userId
    const bl = (await t.call(t.tokA, 'GET', `/projects/${p}/baselines`)).json.data[0].id
    for (const tk of [t.tokB, t.tok(out, t.A.tenantId)]) {
      expect((await t.call(tk, 'GET', `/projects/${p}/schedule`)).status).toBe(404)
      expect((await t.call(tk, 'PATCH', `/activities/${id.A}`, { name: 'Hack' })).status).toBe(404)
      expect((await t.call(tk, 'POST', `/activities/${id.B}/progress`, { pct: '0', tz: TZ })).status).toBe(404)
      expect((await t.call(tk, 'POST', `/baselines/${bl}/decision`, { decision: 'reject', reason: 'x' })).status).toBe(404)
    }
    const pB = (await t.call(t.tokB, 'POST', '/projects', { code: 'OBR-B', name: 'Obra B' })).json.id
    const xB = (await t.call(t.tokB, 'POST', `/projects/${pB}/activities`, { code: 'Z', name: 'Zz', durationDays: 1, plannedStart: T })).json.id
    expect((await t.call(t.tokA, 'POST', `/projects/${p}/activity-links`, { predId: id.A, succId: xB, type: 'FS', lagDays: 0 })).json.error.code).toBe('INVALID_ACTIVITY')
    expect((await t.call(tRO, 'GET', `/projects/${p}/schedule?tz=Mars/X`)).status).toBe(422)
  })
})
