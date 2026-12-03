import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { api, ApiError } from '../../lib/api'
import Attachments, { type Att } from './Attachments'

interface Rfi { id: string; code: string; subject: string; question: string; discipline: string | null; location: string | null; status: string
  due_at: string | null; assignee_name: string | null; created_by_name: string; impact_schedule: boolean; impact_cost: boolean; created_at: string }
interface Detail extends Rfi { responses: { id: string; body: string; official: boolean; author_name: string; created_at: string }[]; allowed: string[]; attachments: Att[] }
interface Member { id: string; name: string; role: string }

const msg = (e: unknown) => e instanceof ApiError ? e.message : 'Erro inesperado.'
const fmt = (d: string | null) => d ? new Date(d).toLocaleString('pt-PT', { dateStyle: 'short', timeStyle: 'short' }) : 'NÃO DISPONÍVEL'
const LABEL: Record<string, string> = { DRAFT: 'Rascunho', OPEN: 'Aberto', ANSWER_PENDING: 'Resposta pendente', ANSWERED: 'Respondido', UNDER_REVIEW: 'Em revisão', CLOSED: 'Fechado', VOID: 'Anulado' }
const ACT: Record<string, { label: string; needs?: string }> = {
  submit: { label: 'Submeter' }, acknowledge: { label: 'Assumir' }, answer: { label: 'Responder', needs: 'Resposta oficial' },
  review: { label: 'Rever resposta' }, reopen: { label: 'Reabrir', needs: 'Motivo da reabertura' }, close: { label: 'Fechar' }, void: { label: 'Anular', needs: 'Motivo da anulação' },
}
const empty = { subject: '', question: '', discipline: '', location: '', due: '', assigneeId: '', impactSchedule: false, impactCost: false }

export default function Rfis({ projectId }: { projectId: string }) {
  const [list, setList] = useState<Rfi[] | null>(null)
  const [members, setMembers] = useState<Member[]>([])
  const [sel, setSel] = useState<Detail | null>(null)
  const [f, setF] = useState(empty), [creating, setCreating] = useState(false)
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const [pending, setPending] = useState<{ action: string; text: string } | null>(null)

  const load = useCallback(() => api<{ data: Rfi[] }>(`/projects/${projectId}/rfis`).then((r) => setList(r.data)).catch((e) => setErr(msg(e))), [projectId])
  useEffect(() => { load(); api<{ data: Member[] }>(`/projects/${projectId}/members`).then((r) => setMembers(r.data)).catch(() => setMembers([])) }, [load, projectId])
  const open = (id: string) => { setErr(''); setPending(null); api<Detail>(`/rfis/${id}`).then(setSel).catch((e) => setErr(msg(e))) }

  const create = async (e: FormEvent) => {
    e.preventDefault(); setErr(''); setBusy(true)
    try {
      const body = { subject: f.subject, question: f.question, impactSchedule: f.impactSchedule, impactCost: f.impactCost,
        ...(f.discipline && { discipline: f.discipline }), ...(f.location && { location: f.location }),
        ...(f.assigneeId && { assigneeId: f.assigneeId }), ...(f.due && { dueAt: new Date(f.due).toISOString() }) }
      const r = await api<{ id: string }>(`/projects/${projectId}/rfis`, { method: 'POST', body })
      setF(empty); setCreating(false); await load(); open(r.id)
    } catch (x) { setErr(msg(x)) } finally { setBusy(false) }
  }
  const act = async (action: string, text?: string) => {
    if (!sel) return
    if (ACT[action].needs && text === undefined) return setPending({ action, text: '' })
    setErr(''); setBusy(true)
    try { await api(`/rfis/${sel.id}/transitions`, { method: 'POST', body: { action, ...(text && { text }) } }); setPending(null); open(sel.id); load() }
    catch (x) { setErr(msg(x)) } finally { setBusy(false) }
  }

  if (sel) return (
    <div className="pj-pane">
      <button type="button" className="pj-link" onClick={() => setSel(null)}>← Todos os RFIs</button>
      <h3>{sel.code} · {sel.subject} <span className={'rfi-st st-' + sel.status}>{LABEL[sel.status]}</span></h3>
      <dl className="rfi-meta">
        <dt>Pergunta</dt><dd className="rfi-q">{sel.question}</dd>
        <dt>Disciplina</dt><dd>{sel.discipline ?? 'NÃO DISPONÍVEL'}</dd><dt>Localização</dt><dd>{sel.location ?? 'NÃO DISPONÍVEL'}</dd>
        <dt>Responsável</dt><dd>{sel.assignee_name ?? 'Não atribuído'}</dd><dt>Data-limite</dt><dd>{fmt(sel.due_at)}</dd>
        <dt>Impacto potencial</dt><dd>{[sel.impact_schedule && 'Prazo', sel.impact_cost && 'Custo'].filter(Boolean).join(' · ') || 'Nenhum indicado'}</dd>
        <dt>Criado por</dt><dd>{sel.created_by_name} · {fmt(sel.created_at)}</dd>
      </dl>
      <h4>Respostas</h4>
      {sel.responses.length === 0 ? <p className="pj-muted">Ainda sem resposta.</p> : sel.responses.map((r) => (
        <blockquote key={r.id} className="rfi-ans">{r.body}<footer>{r.official ? 'Resposta oficial' : 'Comentário'} · {r.author_name} · {fmt(r.created_at)}</footer></blockquote>
      ))}
      <h4>Anexos</h4>
      <Attachments items={sel.attachments} endpoint={`/rfis/${sel.id}/attachments`} canAdd={sel.status !== 'CLOSED' && sel.status !== 'VOID'} onAdded={() => open(sel.id)} />
      <p className="pj-muted rfi-note">A resposta a um RFI não autoriza alterações de prazo, custo ou âmbito. Essas exigem uma ordem de alteração aprovada.</p>
      {pending ? (
        <form className="pj-form" onSubmit={(e) => { e.preventDefault(); act(pending.action, pending.text.trim()) }}>
          <textarea aria-label={ACT[pending.action].needs} placeholder={ACT[pending.action].needs} value={pending.text} onChange={(e) => setPending({ ...pending, text: e.target.value })} required minLength={2} />
          <button type="submit" disabled={busy}>{ACT[pending.action].label}</button>
          <button type="button" onClick={() => setPending(null)}>Cancelar</button>
        </form>
      ) : (
        <div className="pj-form">{sel.allowed.length === 0 ? <span className="pj-muted">Sem ações disponíveis para si neste estado.</span> :
          sel.allowed.map((a) => <button key={a} type="button" disabled={busy} onClick={() => act(a)}>{ACT[a].label}</button>)}</div>
      )}
      {err && <p className="pj-err" role="alert">{err}</p>}
    </div>
  )

  return (
    <div className="pj-pane">
      {creating ? (
        <form className="pj-form" onSubmit={create}>
          <input aria-label="Assunto" placeholder="Assunto" value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} required minLength={3} />
          <textarea aria-label="Pergunta" placeholder="Pergunta técnica e contexto" value={f.question} onChange={(e) => setF({ ...f, question: e.target.value })} required minLength={3} />
          <input aria-label="Disciplina" placeholder="Disciplina (ex.: Estruturas)" value={f.discipline} onChange={(e) => setF({ ...f, discipline: e.target.value })} />
          <input aria-label="Localização" placeholder="Localização (ex.: Bloco A, piso 2)" value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} />
          <select aria-label="Responsável" value={f.assigneeId} onChange={(e) => setF({ ...f, assigneeId: e.target.value })}>
            <option value="">Responsável (opcional)</option>{members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
          <label className="pj-inline">Data-limite <input type="datetime-local" aria-label="Data-limite" value={f.due} onChange={(e) => setF({ ...f, due: e.target.value })} /></label>
          <label className="pj-inline"><input type="checkbox" checked={f.impactSchedule} onChange={(e) => setF({ ...f, impactSchedule: e.target.checked })} /> Impacto potencial no prazo</label>
          <label className="pj-inline"><input type="checkbox" checked={f.impactCost} onChange={(e) => setF({ ...f, impactCost: e.target.checked })} /> Impacto potencial no custo</label>
          <button type="submit" disabled={busy}>{busy ? 'A criar…' : 'Criar RFI (rascunho)'}</button>
          <button type="button" onClick={() => setCreating(false)}>Cancelar</button>
        </form>
      ) : <div className="pj-form"><button type="button" onClick={() => setCreating(true)}>Novo RFI</button></div>}
      {err && <p className="pj-err" role="alert">{err}</p>}
      {!list ? <p className="pj-muted">A carregar…</p> : list.length === 0 ? <p className="pj-muted">Sem RFIs neste projeto.</p> : (
        <table className="pj-table"><thead><tr><th>Código</th><th>Assunto</th><th>Estado</th><th>Responsável</th><th>Data-limite</th></tr></thead>
          <tbody>{list.map((r) => (
            <tr key={r.id} className="pj-row" onClick={() => open(r.id)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && open(r.id)}>
              <td>{r.code}</td><td>{r.subject}</td><td><span className={'rfi-st st-' + r.status}>{LABEL[r.status]}</span></td>
              <td>{r.assignee_name ?? '—'}</td><td>{r.due_at ? fmt(r.due_at) : '—'}</td></tr>
          ))}</tbody></table>
      )}
    </div>
  )
}
