import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { api, ApiError } from '../../lib/api'
import Attachments, { type Att } from './Attachments'

const msg = (e: unknown) => e instanceof ApiError ? e.message : 'Erro inesperado.'
const fmt = (d: string | null) => d ? new Date(d).toLocaleString('pt-PT', { dateStyle: 'short', timeStyle: 'short' }) : 'NÃO DISPONÍVEL'

interface Insp { id: string; code: string; title: string; location: string | null; discipline: string | null; hold_point: boolean; status: string
  items_total: number; items_failed: number; created_by_name: string; completed_by_name: string | null; completed_at: string | null }
interface Item { id: string; position: number; description: string; result: string; note: string | null; updated_by_name: string | null }
interface InspDetail extends Insp { items: Item[]; attachments: Att[]; ncrs: { id: string; code: string; title: string; status: string }[]
  canRecord: boolean; canComplete: boolean; canRaiseNcr: boolean }
interface Ncr { id: string; code: string; title: string; description: string; severity: string; status: string; inspection_id: string | null; inspection_code: string | null
  root_cause: string | null; corrective_action: string | null; assignee_name: string | null; due_at: string | null; created_by_name: string; evidence: number; created_at: string }
interface NcrDetail extends Ncr { attachments: Att[]; allowed: string[]; canAddEvidence: boolean }
interface Member { id: string; name: string; role: string }

const ILABEL: Record<string, string> = { OPEN: 'Em curso', PASSED: 'Aprovada', FAILED: 'Reprovada' }
const IST: Record<string, string> = { OPEN: 'st-OPEN', PASSED: 'st-CLOSED', FAILED: 'st-FAIL' }
const NLABEL: Record<string, string> = { OPEN: 'Aberta', CONTAINED: 'Contida', ROOT_CAUSE_REVIEW: 'Análise de causa', CORRECTIVE_ACTION_PENDING: 'Ação corretiva pendente',
  READY_FOR_REINSPECTION: 'Pronta para re-inspeção', CLOSED: 'Fechada', REJECTED: 'Rejeitada' }
const NST: Record<string, string> = { OPEN: 'st-FAIL', CONTAINED: 'st-OPEN', ROOT_CAUSE_REVIEW: 'st-OPEN', CORRECTIVE_ACTION_PENDING: 'st-OPEN',
  READY_FOR_REINSPECTION: 'st-ANSWERED', CLOSED: 'st-CLOSED', REJECTED: 'st-VOID' }
const SEV: Record<string, string> = { MINOR: 'Menor', MAJOR: 'Maior', CRITICAL: 'Crítica' }
const RES: Record<string, string> = { PENDING: 'Por avaliar', PASS: 'Conforme', FAIL: 'Não conforme', NA: 'N/A' }
const NACT: Record<string, { label: string; needs?: string }> = {
  contain: { label: 'Registar contenção', needs: 'Medida de contenção aplicada' }, analyse: { label: 'Registar causa-raiz', needs: 'Causa-raiz' },
  plan: { label: 'Definir ação corretiva', needs: 'Ação corretiva' }, ready: { label: 'Pronta para re-inspeção' },
  close: { label: 'Validar e fechar' }, reinspect_fail: { label: 'Re-inspeção falhou', needs: 'O que falhou na re-inspeção' }, reject: { label: 'Rejeitar NCR', needs: 'Motivo da rejeição' },
}

export default function Quality({ projectId }: { projectId: string }) {
  const [view, setView] = useState<'insp' | 'ncr'>('insp')
  const [insps, setInsps] = useState<Insp[] | null>(null), [ncrs, setNcrs] = useState<Ncr[] | null>(null), [members, setMembers] = useState<Member[]>([])
  const [selI, setSelI] = useState<InspDetail | null>(null), [selN, setSelN] = useState<NcrDetail | null>(null)
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const [newI, setNewI] = useState<{ title: string; location: string; discipline: string; hold: boolean; items: string } | null>(null)
  const [newN, setNewN] = useState<{ title: string; description: string; severity: string; assigneeId: string; due: string; inspectionId?: string } | null>(null)
  const [pending, setPending] = useState<{ action: string; text: string } | null>(null)
  const [fail, setFail] = useState<{ id: string; note: string } | null>(null)

  const load = useCallback(() => {
    api<{ data: Insp[] }>(`/projects/${projectId}/inspections`).then((r) => setInsps(r.data)).catch((e) => setErr(msg(e)))
    api<{ data: Ncr[] }>(`/projects/${projectId}/ncrs`).then((r) => setNcrs(r.data)).catch((e) => setErr(msg(e)))
  }, [projectId])
  useEffect(() => { load(); api<{ data: Member[] }>(`/projects/${projectId}/members`).then((r) => setMembers(r.data)).catch(() => setMembers([])) }, [load, projectId])
  const openI = (id: string) => { setErr(''); setFail(null); api<InspDetail>(`/inspections/${id}`).then((d) => { setSelN(null); setSelI(d) }).catch((e) => setErr(msg(e))) }
  const openN = (id: string) => { setErr(''); setPending(null); api<NcrDetail>(`/ncrs/${id}`).then((d) => { setSelI(null); setSelN(d) }).catch((e) => setErr(msg(e))) }
  const run = async (fn: () => Promise<unknown>, after: () => void) => {
    setErr(''); setBusy(true)
    try { await fn(); after(); load() } catch (e) { setErr(msg(e)) } finally { setBusy(false) }
  }

  const createI = (e: FormEvent) => { e.preventDefault(); if (!newI) return
    const items = newI.items.split('\n').map((s) => s.trim()).filter(Boolean)
    run(async () => { const r = await api<{ id: string }>(`/projects/${projectId}/inspections`, { method: 'POST', body: {
      title: newI.title, items, holdPoint: newI.hold, ...(newI.location && { location: newI.location }), ...(newI.discipline && { discipline: newI.discipline }) } }); openI(r.id) }, () => setNewI(null)) }
  const createN = (e: FormEvent) => { e.preventDefault(); if (!newN) return
    run(async () => { const r = await api<{ id: string }>(`/projects/${projectId}/ncrs`, { method: 'POST', body: {
      title: newN.title, description: newN.description, severity: newN.severity, ...(newN.inspectionId && { inspectionId: newN.inspectionId }),
      ...(newN.assigneeId && { assigneeId: newN.assigneeId }), ...(newN.due && { dueAt: new Date(newN.due).toISOString() }) } }); setView('ncr'); openN(r.id) }, () => setNewN(null)) }
  const record = (item: string, result: string, note?: string) => selI && run(() => api(`/inspections/${selI.id}/items/${item}`, { method: 'PATCH', body: { result, ...(note && { note }) } }), () => { setFail(null); openI(selI.id) })
  const ncrAct = (action: string, text?: string) => { if (!selN) return
    if (NACT[action].needs && text === undefined) return setPending({ action, text: '' })
    run(() => api(`/ncrs/${selN.id}/transitions`, { method: 'POST', body: { action, ...(text && { text }) } }), () => { setPending(null); openN(selN.id) }) }

  const ncrForm = newN && (
    <form className="pj-form" onSubmit={createN}>
      <b>Nova não-conformidade{newN.inspectionId ? ' (a partir da inspeção)' : ''}</b>
      <input aria-label="Título da NCR" placeholder="Título" value={newN.title} onChange={(e) => setNewN({ ...newN, title: e.target.value })} required minLength={3} />
      <select aria-label="Gravidade" value={newN.severity} onChange={(e) => setNewN({ ...newN, severity: e.target.value })}>
        {Object.entries(SEV).map(([k, v]) => <option key={k} value={k}>Gravidade: {v}</option>)}</select>
      <textarea aria-label="Descrição" placeholder="Descrição do defeito e da evidência" value={newN.description} onChange={(e) => setNewN({ ...newN, description: e.target.value })} required minLength={3} />
      <select aria-label="Responsável pela ação" value={newN.assigneeId} onChange={(e) => setNewN({ ...newN, assigneeId: e.target.value })}>
        <option value="">Responsável (opcional)</option>{members.filter((m) => m.role !== 'READ_ONLY').map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
      <label className="pj-inline">Prazo <input type="datetime-local" aria-label="Prazo" value={newN.due} onChange={(e) => setNewN({ ...newN, due: e.target.value })} /></label>
      <button type="submit" disabled={busy}>Abrir NCR</button><button type="button" onClick={() => setNewN(null)}>Cancelar</button>
    </form>)

  if (selI) return (
    <div className="pj-pane">
      <button type="button" className="pj-link" onClick={() => setSelI(null)}>← Inspeções</button>
      <h3>{selI.code} · {selI.title} <span className={'rfi-st ' + IST[selI.status]}>{ILABEL[selI.status]}</span>{selI.hold_point && <span className="rfi-st st-FAIL">HOLD POINT</span>}</h3>
      <p className="pj-muted">{[selI.discipline, selI.location].filter(Boolean).join(' · ') || 'Disciplina e localização NÃO DISPONÍVEL'} · Criada por {selI.created_by_name}
        {selI.completed_by_name && ` · Concluída por ${selI.completed_by_name} em ${fmt(selI.completed_at)}`}</p>
      <ol className="qa-items">{selI.items.map((it) => (
        <li key={it.id} className={'res-' + it.result}>
          <div><b>{it.description}</b>{it.note && <p className="qa-note">{it.note}</p>}<span className="pj-muted">{RES[it.result]}{it.updated_by_name ? ' · ' + it.updated_by_name : ''}</span></div>
          {selI.canRecord && (fail?.id === it.id ? (
            <form className="pj-form" onSubmit={(e) => { e.preventDefault(); record(it.id, 'FAIL', fail.note.trim()) }}>
              <input aria-label="Defeito encontrado" placeholder="Defeito encontrado" value={fail.note} onChange={(e) => setFail({ ...fail, note: e.target.value })} required minLength={2} autoFocus />
              <button type="submit" disabled={busy}>Registar</button><button type="button" onClick={() => setFail(null)}>Cancelar</button></form>
          ) : (
            <div className="qa-btns" role="group" aria-label={'Resultado: ' + it.description}>
              <button type="button" aria-pressed={it.result === 'PASS'} disabled={busy} onClick={() => record(it.id, 'PASS')}>Conforme</button>
              <button type="button" aria-pressed={it.result === 'FAIL'} disabled={busy} onClick={() => setFail({ id: it.id, note: it.note ?? '' })}>Não conforme</button>
              <button type="button" aria-pressed={it.result === 'NA'} disabled={busy} onClick={() => record(it.id, 'NA')}>N/A</button>
            </div>))}
        </li>))}
      </ol>
      <h4>Evidências</h4>
      <Attachments items={selI.attachments} endpoint={`/inspections/${selI.id}/attachments`} canAdd={selI.canRecord} onAdded={() => openI(selI.id)} />
      <div className="pj-form">
        {selI.canComplete && <button type="button" disabled={busy} onClick={() => run(() => api(`/inspections/${selI.id}/complete`, { method: 'POST' }), () => openI(selI.id))}>{selI.hold_point ? 'Libertar hold point' : 'Concluir inspeção'}</button>}
        {selI.status === 'OPEN' && selI.hold_point && !selI.canComplete && <span className="pj-muted">O hold point só pode ser libertado por um gestor do projeto diferente de quem criou a inspeção.</span>}
        {selI.canRaiseNcr && !newN && <button type="button" onClick={() => setNewN({ title: selI.title, description: selI.items.filter((i) => i.result === 'FAIL').map((i) => `${i.description}: ${i.note}`).join('\n'), severity: 'MAJOR', assigneeId: '', due: '', inspectionId: selI.id })}>Abrir NCR</button>}
      </div>
      {ncrForm}
      {selI.ncrs.length > 0 && <><h4>NCRs desta inspeção</h4><ul className="pj-list">{selI.ncrs.map((n) => (
        <li key={n.id}><button type="button" onClick={() => openN(n.id)}><b>{n.code}</b><span>{n.title}</span><em>{NLABEL[n.status]}</em></button></li>))}</ul></>}
      {err && <p className="pj-err" role="alert">{err}</p>}
    </div>
  )

  if (selN) return (
    <div className="pj-pane">
      <button type="button" className="pj-link" onClick={() => setSelN(null)}>← NCRs</button>
      <h3>{selN.code} · {selN.title} <span className={'rfi-st ' + NST[selN.status]}>{NLABEL[selN.status]}</span><span className={'rfi-st sev-' + selN.severity}>{SEV[selN.severity]}</span></h3>
      <dl className="rfi-meta">
        <dt>Descrição</dt><dd className="rfi-q">{selN.description}</dd>
        <dt>Inspeção</dt><dd>{selN.inspection_code ? <button type="button" className="pj-link" onClick={() => openI(selN.inspection_id!)}>{selN.inspection_code}</button> : 'Sem inspeção associada'}</dd>
        <dt>Responsável</dt><dd>{selN.assignee_name ?? 'Não atribuído'}</dd><dt>Prazo</dt><dd>{fmt(selN.due_at)}</dd>
        <dt>Causa-raiz</dt><dd className="rfi-q">{selN.root_cause ?? 'NÃO DISPONÍVEL'}</dd>
        <dt>Ação corretiva</dt><dd className="rfi-q">{selN.corrective_action ?? 'NÃO DISPONÍVEL'}</dd>
        <dt>Aberta por</dt><dd>{selN.created_by_name} · {fmt(selN.created_at)}</dd>
      </dl>
      <h4>Evidências</h4>
      <Attachments items={selN.attachments} endpoint={`/ncrs/${selN.id}/attachments`} canAdd={selN.canAddEvidence} onAdded={() => openN(selN.id)} />
      <p className="pj-muted rfi-note">O fecho exige evidência e validação por um gestor do projeto que não abriu a NCR.</p>
      {pending ? (
        <form className="pj-form" onSubmit={(e) => { e.preventDefault(); ncrAct(pending.action, pending.text.trim()) }}>
          <textarea aria-label={NACT[pending.action].needs} placeholder={NACT[pending.action].needs} value={pending.text} onChange={(e) => setPending({ ...pending, text: e.target.value })} required minLength={2} autoFocus />
          <button type="submit" disabled={busy}>{NACT[pending.action].label}</button><button type="button" onClick={() => setPending(null)}>Cancelar</button>
        </form>
      ) : (
        <div className="pj-form">{selN.allowed.length === 0 ? <span className="pj-muted">Sem ações disponíveis para si neste estado.</span> :
          selN.allowed.map((a) => <button key={a} type="button" disabled={busy} onClick={() => ncrAct(a)}>{NACT[a].label}</button>)}</div>
      )}
      {err && <p className="pj-err" role="alert">{err}</p>}
    </div>
  )

  return (
    <div className="pj-pane">
      <div className="pj-tabs" role="tablist" aria-label="Qualidade">
        <button type="button" role="tab" aria-selected={view === 'insp'} onClick={() => setView('insp')}>Inspeções</button>
        <button type="button" role="tab" aria-selected={view === 'ncr'} onClick={() => setView('ncr')}>Não-conformidades{ncrs ? ` (${ncrs.filter((n) => n.status !== 'CLOSED' && n.status !== 'REJECTED').length} abertas)` : ''}</button>
      </div>
      {view === 'insp' ? (<>
        {newI ? (
          <form className="pj-form" onSubmit={createI}>
            <input aria-label="Título da inspeção" placeholder="Título (ex.: Laje L2 antes de betonar)" value={newI.title} onChange={(e) => setNewI({ ...newI, title: e.target.value })} required minLength={3} />
            <input aria-label="Disciplina" placeholder="Disciplina" value={newI.discipline} onChange={(e) => setNewI({ ...newI, discipline: e.target.value })} />
            <input aria-label="Localização" placeholder="Localização" value={newI.location} onChange={(e) => setNewI({ ...newI, location: e.target.value })} />
            <textarea aria-label="Itens do checklist" placeholder={'Itens do checklist, um por linha\nArmadura conforme desenho\nRecobrimento ≥ 30 mm'} value={newI.items} onChange={(e) => setNewI({ ...newI, items: e.target.value })} required />
            <label className="pj-inline"><input type="checkbox" checked={newI.hold} onChange={(e) => setNewI({ ...newI, hold: e.target.checked })} /> Hold point (paragem obrigatória: a obra só avança após libertação)</label>
            <button type="submit" disabled={busy}>Criar inspeção</button><button type="button" onClick={() => setNewI(null)}>Cancelar</button>
          </form>
        ) : <div className="pj-form"><button type="button" onClick={() => setNewI({ title: '', location: '', discipline: '', hold: false, items: '' })}>Nova inspeção</button></div>}
        {!insps ? <p className="pj-muted">A carregar…</p> : insps.length === 0 ? <p className="pj-muted">Sem inspeções neste projeto.</p> : (
          <table className="pj-table"><thead><tr><th>Código</th><th>Título</th><th>Estado</th><th>Itens</th><th>Hold point</th></tr></thead>
            <tbody>{insps.map((i) => (
              <tr key={i.id} className="pj-row" tabIndex={0} onClick={() => openI(i.id)} onKeyDown={(e) => e.key === 'Enter' && openI(i.id)}>
                <td>{i.code}</td><td>{i.title}</td><td><span className={'rfi-st ' + IST[i.status]}>{ILABEL[i.status]}</span></td>
                <td>{i.items_total}{i.items_failed ? ` (${i.items_failed} NC)` : ''}</td><td>{i.hold_point ? 'Sim' : '—'}</td></tr>))}</tbody></table>
        )}
      </>) : (<>
        {ncrForm ?? <div className="pj-form"><button type="button" onClick={() => setNewN({ title: '', description: '', severity: 'MINOR', assigneeId: '', due: '' })}>Nova NCR</button></div>}
        {!ncrs ? <p className="pj-muted">A carregar…</p> : ncrs.length === 0 ? <p className="pj-muted">Sem não-conformidades neste projeto.</p> : (
          <table className="pj-table"><thead><tr><th>Código</th><th>Título</th><th>Gravidade</th><th>Estado</th><th>Responsável</th><th>Prazo</th></tr></thead>
            <tbody>{ncrs.map((n) => (
              <tr key={n.id} className="pj-row" tabIndex={0} onClick={() => openN(n.id)} onKeyDown={(e) => e.key === 'Enter' && openN(n.id)}>
                <td>{n.code}</td><td>{n.title}</td><td><span className={'rfi-st sev-' + n.severity}>{SEV[n.severity]}</span></td>
                <td><span className={'rfi-st ' + NST[n.status]}>{NLABEL[n.status]}</span></td><td>{n.assignee_name ?? '—'}</td><td>{n.due_at ? fmt(n.due_at) : '—'}</td></tr>))}</tbody></table>
        )}
      </>)}
      {err && <p className="pj-err" role="alert">{err}</p>}
    </div>
  )
}
