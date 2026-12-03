import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { api, ApiError } from '../../lib/api'
import Attachments, { type Att } from './Attachments'

const F = [['weather', 'Meteorologia'], ['workers', 'Mão de obra (nº)'], ['equipment', 'Equipamentos'], ['activities', 'Atividades executadas'],
  ['interruptions', 'Interrupções'], ['incidents', 'Incidentes'], ['observations', 'Observações']] as const
type Key = typeof F[number][0]
interface Log { id: string; log_date: string; timezone: string; status: string; created_by_name: string; photos: number; workers: number | null; weather: string | null; [k: string]: unknown }
interface Detail extends Log { attachments: Att[]; canEdit: boolean; allowed: string[] }
const LABEL: Record<string, string> = { DRAFT: 'Rascunho', SUBMITTED: 'Submetido', APPROVED: 'Aprovado', RETURNED: 'Devolvido' }
const ST: Record<string, string> = { DRAFT: '', SUBMITTED: 'st-ANSWERED', APPROVED: 'st-CLOSED', RETURNED: 'st-OPEN' }
const msg = (e: unknown) => e instanceof ApiError ? e.message : 'Erro inesperado.'
const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Africa/Maputo'
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date())

export default function DailyLogs({ projectId }: { projectId: string }) {
  const [list, setList] = useState<Log[] | null>(null), [sel, setSel] = useState<Detail | null>(null)
  const [date, setDate] = useState(today()), [form, setForm] = useState<Record<Key, string>>({} as Record<Key, string>)
  const [err, setErr] = useState(''), [ok, setOk] = useState(''), [busy, setBusy] = useState(false), [ret, setRet] = useState<string | null>(null)

  const load = useCallback(() => api<{ data: Log[] }>(`/projects/${projectId}/daily-logs`).then((r) => setList(r.data)).catch((e) => setErr(msg(e))), [projectId])
  useEffect(() => { load() }, [load])
  const open = (id: string) => api<Detail>(`/daily-logs/${id}`).then((d) => {
    setSel(d); setRet(null); setForm(Object.fromEntries(F.map(([k]) => [k, d[k] == null ? '' : String(d[k])])) as Record<Key, string>)
  }).catch((e) => setErr(msg(e)))
  const run = async (fn: () => Promise<unknown>, done: string, after?: () => void) => {
    setErr(''); setOk(''); setBusy(true)
    try { await fn(); setOk(done); after?.(); load() } catch (e) { setErr(msg(e)) } finally { setBusy(false) }
  }
  const payload = () => Object.fromEntries(F.map(([k]) => [k, k === 'workers' ? (form[k] === '' ? null : Number(form[k])) : (form[k]?.trim() || null)]))

  const create = (e: FormEvent) => { e.preventDefault(); run(async () => {
    try { const r = await api<{ id: string }>(`/projects/${projectId}/daily-logs`, { method: 'POST', body: { logDate: date, timezone: tz } }); await open(r.id) }
    catch (x) { if (x instanceof ApiError && x.code === 'DAILY_LOG_EXISTS') { await open(String(x.details?.id)); return } throw x }
  }, '') }

  if (sel) return (
    <div className="pj-pane">
      <button type="button" className="pj-link" onClick={() => { setSel(null); setOk('') }}>← Todos os diários</button>
      <h3>Diário de {new Date(sel.log_date + 'T12:00:00').toLocaleDateString('pt-PT', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
        <span className={'rfi-st ' + ST[sel.status]}>{LABEL[sel.status]}</span></h3>
      <p className="pj-muted">Fuso: {sel.timezone} · Elaborado por {sel.created_by_name}</p>
      <form className="log-form" onSubmit={(e) => { e.preventDefault(); run(() => api(`/daily-logs/${sel.id}`, { method: 'PATCH', body: payload() }), 'Diário guardado.', () => open(sel.id)) }}>
        {F.map(([k, l]) => (
          <label key={k}><span>{l}</span>
            {k === 'workers' || k === 'weather'
              ? <input type={k === 'workers' ? 'number' : 'text'} min={0} value={form[k] ?? ''} disabled={!sel.canEdit} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />
              : <textarea value={form[k] ?? ''} disabled={!sel.canEdit} placeholder={sel.canEdit ? '' : 'NÃO DISPONÍVEL'} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />}
          </label>))}
        {sel.canEdit && <div className="pj-form"><button type="submit" disabled={busy}>Guardar</button></div>}
      </form>
      <h4>Fotografias</h4>
      <Attachments items={sel.attachments} endpoint={`/daily-logs/${sel.id}/attachments`} canAdd={sel.canEdit} photosOnly onAdded={() => open(sel.id)} />
      {ret !== null ? (
        <form className="pj-form" onSubmit={(e) => { e.preventDefault(); run(() => api(`/daily-logs/${sel.id}/transitions`, { method: 'POST', body: { action: 'return', text: ret.trim() } }), 'Diário devolvido.', () => open(sel.id)) }}>
          <textarea aria-label="Motivo da devolução" placeholder="Motivo da devolução" value={ret} onChange={(e) => setRet(e.target.value)} required minLength={3} />
          <button type="submit" disabled={busy}>Devolver</button><button type="button" onClick={() => setRet(null)}>Cancelar</button>
        </form>
      ) : sel.allowed.length > 0 && (
        <div className="pj-form">
          {sel.allowed.includes('submit') && <button type="button" disabled={busy} onClick={() => run(async () => { await api(`/daily-logs/${sel.id}`, { method: 'PATCH', body: payload() }); await api(`/daily-logs/${sel.id}/transitions`, { method: 'POST', body: { action: 'submit' } }) }, 'Diário submetido para aprovação.', () => open(sel.id))}>Submeter para aprovação</button>}
          {sel.allowed.includes('approve') && <button type="button" disabled={busy} onClick={() => run(() => api(`/daily-logs/${sel.id}/transitions`, { method: 'POST', body: { action: 'approve' } }), 'Diário aprovado.', () => open(sel.id))}>Aprovar</button>}
          {sel.allowed.includes('return') && <button type="button" onClick={() => setRet('')}>Devolver</button>}
        </div>
      )}
      {sel.status === 'SUBMITTED' && !sel.allowed.length && <p className="pj-muted">A aguardar aprovação do gestor do projeto (quem elabora não aprova).</p>}
      {err && <p className="pj-err" role="alert">{err}</p>}{ok && <p className="pj-ok" role="status">{ok}</p>}
    </div>
  )

  return (
    <div className="pj-pane">
      <form className="pj-form" onSubmit={create}>
        <label className="pj-inline">Data <input type="date" aria-label="Data do diário" value={date} max={today()} onChange={(e) => setDate(e.target.value)} required /></label>
        <button type="submit" disabled={busy}>Abrir diário do dia</button>
      </form>
      {err && <p className="pj-err" role="alert">{err}</p>}
      {!list ? <p className="pj-muted">A carregar…</p> : list.length === 0 ? <p className="pj-muted">Ainda não há diários neste projeto.</p> : (
        <table className="pj-table"><thead><tr><th>Data</th><th>Estado</th><th>Meteorologia</th><th>Mão de obra</th><th>Fotos</th><th>Autor</th></tr></thead>
          <tbody>{list.map((l) => (
            <tr key={l.id} className="pj-row" tabIndex={0} onClick={() => open(l.id)} onKeyDown={(e) => e.key === 'Enter' && open(l.id)}>
              <td>{l.log_date}</td><td><span className={'rfi-st ' + ST[l.status]}>{LABEL[l.status]}</span></td>
              <td>{l.weather ?? '—'}</td><td>{l.workers ?? '—'}</td><td>{l.photos}</td><td>{l.created_by_name}</td></tr>))}</tbody></table>
      )}
    </div>
  )
}
