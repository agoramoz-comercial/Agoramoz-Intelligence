import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { api, ApiError } from '../../lib/api'

const NA = 'NÃO DISPONÍVEL'
interface Act { id: string; code: string; name: string; wbs: string | null; duration_days: number; milestone?: boolean; planned_start: string; planned_finish?: string
  forecast_start?: string; forecast_finish?: string; baseline_start?: string; baseline_finish?: string; actual_start: string | null; actual_finish: string | null
  total_float?: number; critical?: boolean; finish_variance_days?: number | string; reported_pct: string; approved_pct: string; report_status: string
  reported_by_name: string | null; canApprove?: boolean }
interface Link { id: string; pred_id: string; succ_id: string; type: string; lag_days: number }
interface Sched { dataDate: string; timezone: string; activities: Act[]; links: Link[]; notes: string[]; canPlan: boolean; canReport: boolean
  baseline: { number: number; project_finish: string } | null
  summary: { plannedStart: string; plannedFinish: string; forecastFinish: string; baselineFinish: string; finishVarianceDays: number | string
    progressPlanned: string; progressReported: string; progressApproved: string; criticalPath: string[] } | null }
interface Bl { id: string; number: number; reason: string; status: string; project_finish: string; created_by_name: string; decision_reason: string | null; canDecide: boolean }

const msg = (e: unknown) => e instanceof ApiError ? e.message : 'Erro inesperado.'
const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Africa/Maputo'
const RS: Record<string, [string, string]> = { NONE: ['—', ''], REPORTED: ['Por aprovar', 'st-ANSWERED'], APPROVED: ['Aprovado', 'st-CLOSED'], RETURNED: ['Devolvido', 'st-OPEN'] }
const BS: Record<string, [string, string]> = { PROPOSED: ['Proposta', 'st-ANSWERED'], APPROVED: ['Aprovada', 'st-CLOSED'], REJECTED: ['Rejeitada', 'st-VOID'] }
const pctTxt = (v: string) => v === NA ? NA : `${v.replace('.', ',')} %`
const days = (v: number | string) => typeof v === 'string' ? v : v === 0 ? '0 dias' : `${v > 0 ? '+' : '−'}${Math.abs(v)} dias`

export default function Schedule({ projectId }: { projectId: string }) {
  const [s, setS] = useState<Sched | null>(null), [bls, setBls] = useState<Bl[]>([])
  const [err, setErr] = useState(''), [ok, setOk] = useState(''), [busy, setBusy] = useState(false)
  const [na, setNa] = useState({ code: '', name: '', wbs: '', durationDays: '', plannedStart: '' })
  const [nl, setNl] = useState({ predId: '', succId: '', type: 'FS', lagDays: '0' }), [reason, setReason] = useState('')
  const [prog, setProg] = useState<{ id: string; pct: string; actualStart: string; actualFinish: string } | null>(null)

  const load = useCallback(async () => {
    const [a, b] = await Promise.all([api<Sched>(`/projects/${projectId}/schedule?tz=${encodeURIComponent(tz)}`), api<{ data: Bl[] }>(`/projects/${projectId}/baselines`)])
    setS(a); setBls(b.data)
  }, [projectId])
  useEffect(() => { load().catch((x) => setErr(msg(x))) }, [load])
  const run = async (fn: () => Promise<unknown>, done: string) => {
    setErr(''); setOk(''); setBusy(true)
    try { await fn(); setOk(done); await load() } catch (x) { setErr(msg(x)) } finally { setBusy(false) }
  }
  if (!s) return <div className="pj-pane"><p className="pj-muted">{err || 'A carregar…'}</p></div>
  const code = (id: string) => s.activities.find((a) => a.id === id)?.code ?? '?'
  const sm = s.summary

  const addAct = (e: FormEvent) => { e.preventDefault(); run(async () => {
    await api(`/projects/${projectId}/activities`, { method: 'POST', body: { code: na.code, name: na.name, durationDays: Number(na.durationDays),
      ...(na.wbs ? { wbs: na.wbs } : {}), ...(na.plannedStart ? { plannedStart: na.plannedStart } : {}) } })
    setNa({ code: '', name: '', wbs: '', durationDays: '', plannedStart: '' })
  }, 'Atividade criada.') }
  const addLink = (e: FormEvent) => { e.preventDefault(); run(() => api(`/projects/${projectId}/activity-links`, { method: 'POST', body: { ...nl, lagDays: Number(nl.lagDays) } }), 'Ligação criada.') }
  const saveProg = (e: FormEvent) => { e.preventDefault(); if (!prog) return
    run(async () => { await api(`/activities/${prog.id}/progress`, { method: 'POST', body: { pct: prog.pct.replace(',', '.'), tz,
      actualStart: prog.actualStart || null, actualFinish: prog.actualFinish || null } }); setProg(null) }, 'Progresso reportado; aguarda aprovação.') }

  return (
    <div className="pj-pane">
      {err && <p className="pj-err" role="alert">{err}</p>}{ok && <p className="pj-ok">{ok}</p>}
      <h3>Cronograma {s.baseline ? `· baseline ${s.baseline.number}` : ''}</h3>
      <p className="pj-muted">Data de corte {s.dataDate} ({s.timezone})</p>
      {sm && <dl className="cs-grid">
        {([['Início planeado', sm.plannedStart], ['Fim planeado', sm.plannedFinish], ['Fim da baseline', sm.baselineFinish], ['Fim previsto', sm.forecastFinish],
          ['Variação de prazo', days(sm.finishVarianceDays)], ['Progresso planeado', pctTxt(sm.progressPlanned)], ['Progresso reportado', pctTxt(sm.progressReported)],
          ['Progresso aprovado', pctTxt(sm.progressApproved)]] as const).map(([k, v]) => (
          <div key={k} className={k === 'Variação de prazo' && typeof sm.finishVarianceDays === 'number' && sm.finishVarianceDays < 0 ? 'cs-neg' : ''}><dt>{k}</dt><dd>{v}</dd></div>))}
      </dl>}
      {sm && <p className="pj-muted">Caminho crítico: {sm.criticalPath.join(' → ') || '—'}</p>}
      {s.notes.map((n) => <p key={n} className="pj-muted">{n}</p>)}

      {s.activities.length > 0 && <div className="bq-scroll"><table className="pj-table bq-table sc-table">
        <thead><tr><th>Código</th><th>Atividade</th><th className="num">Dur.</th><th>Planeado</th><th>Baseline</th><th>Previsto / real</th><th className="num">Folga</th>
          <th className="num">Var.</th><th className="num">Rep.</th><th className="num">Aprov.</th><th>Estado</th><th /></tr></thead>
        <tbody>{s.activities.map((a) => (
          <tr key={a.id} className={a.critical ? 'sc-crit' : ''}>
            <td>{a.code}{a.milestone ? ' ◆' : ''}</td><td>{a.name}{a.wbs ? <span className="pj-muted"> · {a.wbs}</span> : null}</td><td className="num">{a.duration_days}</td>
            <td>{a.planned_start}{a.planned_finish ? ` → ${a.planned_finish}` : ''}</td>
            <td>{a.baseline_start && a.baseline_start !== NA ? `${a.baseline_start} → ${a.baseline_finish}` : NA}</td>
            <td>{a.forecast_start ? `${a.actual_start ? 'R ' : ''}${a.forecast_start} → ${a.actual_finish ? 'R ' : ''}${a.forecast_finish}` : '—'}</td>
            <td className="num">{a.total_float ?? '—'}</td><td className="num">{a.finish_variance_days === undefined ? '—' : days(a.finish_variance_days)}</td>
            <td className="num">{pctTxt(a.reported_pct)}</td><td className="num">{pctTxt(a.approved_pct)}</td>
            <td><span className={`rfi-st ${RS[a.report_status][1]}`}>{RS[a.report_status][0]}</span></td>
            <td className="sc-act">
              {s.canReport && <button type="button" className="pj-link" onClick={() => setProg({ id: a.id, pct: a.reported_pct.replace(/\.00$/, ''), actualStart: a.actual_start ?? '', actualFinish: a.actual_finish ?? '' })}>Reportar</button>}
              {a.canApprove && <>
                <button type="button" className="pj-btn" disabled={busy} onClick={() => run(() => api(`/activities/${a.id}/progress/decision`, { method: 'POST', body: { decision: 'approve' } }), `Progresso de ${a.code} aprovado.`)}>Aprovar</button>
                <button type="button" className="pj-link" disabled={busy} onClick={() => { const r = window.prompt('Motivo da devolução'); if (r?.trim()) run(() => api(`/activities/${a.id}/progress/decision`, { method: 'POST', body: { decision: 'return', reason: r } }), 'Progresso devolvido.') }}>Devolver</button></>}
            </td></tr>))}</tbody></table></div>}

      {prog && <form className="pj-form cs-form" onSubmit={saveProg} aria-label="Reportar progresso">
        <strong>{code(prog.id)}</strong>
        <label>% concluído<input aria-label="Percentagem" inputMode="decimal" required value={prog.pct} onChange={(x) => setProg({ ...prog, pct: x.target.value })} /></label>
        <label>Início real<input aria-label="Início real" type="date" value={prog.actualStart} onChange={(x) => setProg({ ...prog, actualStart: x.target.value })} /></label>
        <label>Conclusão real<input aria-label="Conclusão real" type="date" value={prog.actualFinish} onChange={(x) => setProg({ ...prog, actualFinish: x.target.value })} /></label>
        <button className="pj-btn" disabled={busy}>Reportar progresso</button><button type="button" className="pj-link" onClick={() => setProg(null)}>Cancelar</button>
      </form>}

      {s.canPlan && <>
        <h4>Planear</h4>
        <form className="pj-form cs-form" onSubmit={addAct} aria-label="Nova atividade">
          <input aria-label="Código da atividade" placeholder="Código" required value={na.code} onChange={(x) => setNa({ ...na, code: x.target.value })} />
          <input aria-label="Nome da atividade" placeholder="Atividade" required minLength={2} value={na.name} onChange={(x) => setNa({ ...na, name: x.target.value })} />
          <input aria-label="WBS" placeholder="WBS" value={na.wbs} onChange={(x) => setNa({ ...na, wbs: x.target.value })} />
          <input aria-label="Duração (dias)" placeholder="Dias (0 = marco)" type="number" min={0} required value={na.durationDays} onChange={(x) => setNa({ ...na, durationDays: x.target.value })} />
          <input aria-label="Início planeado" type="date" value={na.plannedStart} onChange={(x) => setNa({ ...na, plannedStart: x.target.value })} />
          <button className="pj-btn" disabled={busy}>Adicionar atividade</button>
        </form>
        {s.activities.length > 1 && <form className="pj-form cs-form" onSubmit={addLink} aria-label="Nova ligação">
          <select aria-label="Predecessora" required value={nl.predId} onChange={(x) => setNl({ ...nl, predId: x.target.value })}><option value="">Predecessora…</option>{s.activities.map((a) => <option key={a.id} value={a.id}>{a.code}</option>)}</select>
          <select aria-label="Tipo de ligação" value={nl.type} onChange={(x) => setNl({ ...nl, type: x.target.value })}>{['FS', 'SS', 'FF', 'SF'].map((v) => <option key={v}>{v}</option>)}</select>
          <select aria-label="Sucessora" required value={nl.succId} onChange={(x) => setNl({ ...nl, succId: x.target.value })}><option value="">Sucessora…</option>{s.activities.map((a) => <option key={a.id} value={a.id}>{a.code}</option>)}</select>
          <input aria-label="Desfasamento (dias)" type="number" min={-365} max={365} value={nl.lagDays} onChange={(x) => setNl({ ...nl, lagDays: x.target.value })} />
          <button className="pj-btn" disabled={busy}>Ligar</button>
        </form>}
        {s.links.length > 0 && <p className="pj-muted sc-links">Ligações: {s.links.map((l) => (
          <span key={l.id}>{code(l.pred_id)} {l.type}{l.lag_days ? (l.lag_days > 0 ? `+${l.lag_days}` : l.lag_days) : ''} {code(l.succ_id)}
            <button type="button" className="pj-link" aria-label={`Remover ligação ${code(l.pred_id)} ${code(l.succ_id)}`} onClick={() => run(() => api(`/activity-links/${l.id}`, { method: 'DELETE' }), 'Ligação removida.')}>×</button></span>))}</p>}
        <form className="pj-form cs-form" aria-label="Propor baseline" onSubmit={(e) => { e.preventDefault(); run(async () => { await api(`/projects/${projectId}/baselines`, { method: 'POST', body: { reason } }); setReason('') }, 'Baseline proposta; aguarda aprovação de outro gestor.') }}>
          <input aria-label="Razão da baseline" placeholder="Razão da nova baseline" required minLength={3} value={reason} onChange={(x) => setReason(x.target.value)} />
          <button className="pj-btn" disabled={busy}>Propor baseline</button>
        </form>
      </>}
      {bls.length > 0 && <table className="pj-table"><thead><tr><th>Baseline</th><th>Razão</th><th>Fim</th><th>Estado</th><th>Proposta por</th><th /></tr></thead>
        <tbody>{bls.map((b) => (
          <tr key={b.id}><td>{b.number}</td><td>{b.reason}{b.decision_reason ? ` — ${b.decision_reason}` : ''}</td><td>{b.project_finish}</td>
            <td><span className={`rfi-st ${BS[b.status][1]}`}>{BS[b.status][0]}</span></td><td>{b.created_by_name}</td>
            <td>{b.canDecide && <>
              <button type="button" className="pj-btn" disabled={busy} onClick={() => run(() => api(`/baselines/${b.id}/decision`, { method: 'POST', body: { decision: 'approve' } }), 'Baseline aprovada.')}>Aprovar baseline</button>
              <button type="button" className="pj-link" disabled={busy} onClick={() => { const r = window.prompt('Motivo da rejeição'); if (r?.trim()) run(() => api(`/baselines/${b.id}/decision`, { method: 'POST', body: { decision: 'reject', reason: r } }), 'Baseline rejeitada.') }}>Rejeitar</button></>}</td></tr>))}
        </tbody></table>}
    </div>
  )
}
