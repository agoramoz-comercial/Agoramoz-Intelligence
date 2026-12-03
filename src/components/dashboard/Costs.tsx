import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { api, ApiError } from '../../lib/api'
import { fmt } from './Boq'

const NA = 'NÃO DISPONÍVEL'
interface Summary { currency: string; original: string; approvedChanges: string; pendingChanges: string; current: string; committed: string; actual: string; paid: string
  payable: string; uncommittedActual: string; etc: string; etcBasis?: string; eac: string; variance: string; cashflow: { month: string; actual: string; paid: string }[]; canWrite?: boolean; notes: string[] }
interface Entry { id: string; kind: string; amount: string; currency: string; entry_date: string; counterparty: string | null; reference: string | null; description: string
  boq_code: string | null; reverses_id: string | null; reversed: boolean; created_by_name: string }
interface Co { id: string; code: string; title: string; justification: string; amount: string; currency: string; status: string; decision_reason: string | null
  created_by_name: string; decided_by_name: string | null; canDecide: boolean }

const msg = (e: unknown) => e instanceof ApiError ? e.message : 'Erro inesperado.'
const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Africa/Maputo'
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date())
const KIND: Record<string, string> = { COMMITMENT: 'Compromisso', ACTUAL: 'Custo realizado', PAYMENT: 'Pagamento' }
const COST: Record<string, [string, string]> = { SUBMITTED: ['Submetida', 'st-ANSWERED'], APPROVED: ['Aprovada', 'st-CLOSED'], REJECTED: ['Rejeitada', 'st-VOID'] }
const m = (v: string, c: string) => v === NA ? NA : `${fmt(v, 2)} ${c}`
const dec = (v: string) => v.replace(/\s/g, '').replace(',', '.')

export default function Costs({ projectId }: { projectId: string }) {
  const [s, setS] = useState<Summary | null>(null), [entries, setEntries] = useState<Entry[]>([]), [cos, setCos] = useState<Co[]>([])
  const [err, setErr] = useState(''), [ok, setOk] = useState(''), [busy, setBusy] = useState(false)
  const [e, setE] = useState({ kind: 'COMMITMENT', amount: '', entryDate: today(), description: '', counterparty: '', reference: '', boqCode: '' })
  const [co, setCo] = useState({ title: '', justification: '', amount: '' }), [etc, setEtc] = useState({ etc: '', basis: '' })
  const [rej, setRej] = useState<{ id: string; reason: string } | null>(null)

  const load = useCallback(async () => {
    const [a, b, c] = await Promise.all([api<Summary>(`/projects/${projectId}/costs`), api<{ data: Entry[] }>(`/projects/${projectId}/cost-entries`),
      api<{ data: Co[] }>(`/projects/${projectId}/change-orders`)])
    setS(a); setEntries(b.data); setCos(c.data)
  }, [projectId])
  useEffect(() => { load().catch((x) => setErr(msg(x))) }, [load])
  const run = async (fn: () => Promise<unknown>, done: string) => {
    setErr(''); setOk(''); setBusy(true)
    try { await fn(); setOk(done); await load() } catch (x) { setErr(msg(x)) } finally { setBusy(false) }
  }
  if (!s) return <div className="pj-pane"><p className="pj-muted">{err || 'A carregar…'}</p></div>
  const cur = s.currency, noBudget = cur === NA

  const addEntry = (ev: FormEvent) => { ev.preventDefault(); run(async () => {
    await api(`/projects/${projectId}/cost-entries`, { method: 'POST', body: { kind: e.kind, amount: dec(e.amount), currency: cur, entryDate: e.entryDate, timezone: tz,
      description: e.description, ...(e.counterparty ? { counterparty: e.counterparty } : {}), ...(e.reference ? { reference: e.reference } : {}), ...(e.boqCode ? { boqCode: e.boqCode } : {}) } })
    setE({ ...e, amount: '', description: '', reference: '' })
  }, `${KIND[e.kind]} registado.`) }

  return (
    <div className="pj-pane">
      {err && <p className="pj-err" role="alert">{err}</p>}{ok && <p className="pj-ok">{ok}</p>}
      <section aria-label="Resumo de custos">
        <h3>Controlo de custos {noBudget ? '' : `· ${cur}`}</h3>
        <dl className="cs-grid">
          {([['Orçamento original', s.original], ['Alterações aprovadas', s.approvedChanges], ['Orçamento atual', s.current], ['Alterações pendentes', s.pendingChanges],
            ['Comprometido', s.committed], ['Realizado', s.actual], ['Pago', s.paid], ['Por pagar', s.payable],
            ['ETC (a concluir)', s.etc], ['EAC (estimativa final)', s.eac], ['Variação (atual − EAC)', s.variance]] as const).map(([k, v]) => (
            <div key={k} className={k.startsWith('Variação') && v !== NA && v.startsWith('-') ? 'cs-neg' : ''}><dt>{k}</dt><dd>{m(v, cur)}</dd></div>))}
        </dl>
        {s.notes.map((n) => <p key={n} className="pj-muted">{n}</p>)}
        {s.etcBasis && s.etcBasis !== NA && <p className="pj-muted">Base da ETC: {s.etcBasis}</p>}
      </section>

      {!noBudget && <>
        {s.cashflow.length > 0 && (
          <section aria-label="Cash flow"><h4>Cash flow mensal</h4>
            <table className="pj-table bq-table"><thead><tr><th>Mês</th><th className="num">Realizado</th><th className="num">Pago</th></tr></thead>
              <tbody>{s.cashflow.map((c) => <tr key={c.month}><td>{c.month}</td><td className="num">{fmt(c.actual, 2)}</td><td className="num">{fmt(c.paid, 2)}</td></tr>)}</tbody></table>
          </section>)}

        <section aria-label="Ordens de alteração"><h4>Ordens de alteração</h4>
          <form className="pj-form cs-form" onSubmit={(ev) => { ev.preventDefault(); run(async () => {
            await api(`/projects/${projectId}/change-orders`, { method: 'POST', body: { ...co, amount: dec(co.amount), currency: cur } }); setCo({ title: '', justification: '', amount: '' })
          }, 'Ordem de alteração submetida.') }}>
            <input aria-label="Título da alteração" placeholder="Título" required minLength={3} value={co.title} onChange={(x) => setCo({ ...co, title: x.target.value })} />
            <input aria-label="Justificação" placeholder="Justificação" required minLength={3} value={co.justification} onChange={(x) => setCo({ ...co, justification: x.target.value })} />
            <input aria-label="Valor da alteração" placeholder={`Valor (${cur}, negativo reduz)`} inputMode="decimal" required value={co.amount} onChange={(x) => setCo({ ...co, amount: x.target.value })} />
            <button className="pj-btn" disabled={busy}>Submeter alteração</button>
          </form>
          {cos.length > 0 && <table className="pj-table"><thead><tr><th>Código</th><th>Título</th><th className="num">Valor</th><th>Estado</th><th>Proposta por</th><th /></tr></thead>
            <tbody>{cos.map((c) => (
              <tr key={c.id}><td>{c.code}</td><td title={c.justification}>{c.title}{c.decision_reason ? ` — ${c.decision_reason}` : ''}</td><td className="num">{m(c.amount, c.currency)}</td>
                <td><span className={`rfi-st ${COST[c.status][1]}`}>{COST[c.status][0]}</span></td><td>{c.created_by_name}</td>
                <td>{c.canDecide && (rej?.id === c.id
                  ? <form className="cs-inline" onSubmit={(ev) => { ev.preventDefault(); run(() => api(`/change-orders/${c.id}/decision`, { method: 'POST', body: { decision: 'reject', reason: rej.reason } }).then(() => setRej(null)), 'Alteração rejeitada.') }}>
                      <input aria-label="Motivo da rejeição" required value={rej.reason} onChange={(x) => setRej({ id: c.id, reason: x.target.value })} /><button className="pj-btn" disabled={busy}>Confirmar</button></form>
                  : <><button type="button" className="pj-btn" disabled={busy} onClick={() => run(() => api(`/change-orders/${c.id}/decision`, { method: 'POST', body: { decision: 'approve' } }), 'Alteração aprovada.')}>Aprovar</button>
                      <button type="button" className="pj-link" onClick={() => setRej({ id: c.id, reason: '' })}>Rejeitar</button></>)}</td></tr>))}</tbody></table>}
        </section>

        <section aria-label="Lançamentos"><h4>Lançamentos</h4>
          {s.canWrite && <>
            <form className="pj-form cs-form" onSubmit={addEntry} aria-label="Novo lançamento">
              <select aria-label="Tipo de lançamento" value={e.kind} onChange={(x) => setE({ ...e, kind: x.target.value })}>{Object.entries(KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
              <input aria-label="Valor" placeholder={`Valor (${cur})`} inputMode="decimal" required value={e.amount} onChange={(x) => setE({ ...e, amount: x.target.value })} />
              <input aria-label="Data" type="date" required value={e.entryDate} onChange={(x) => setE({ ...e, entryDate: x.target.value })} />
              <input aria-label="Descrição do lançamento" placeholder="Descrição" required minLength={2} value={e.description} onChange={(x) => setE({ ...e, description: x.target.value })} />
              <input aria-label="Fornecedor" placeholder="Fornecedor" value={e.counterparty} onChange={(x) => setE({ ...e, counterparty: x.target.value })} />
              <input aria-label="Referência" placeholder="Nº doc." value={e.reference} onChange={(x) => setE({ ...e, reference: x.target.value })} />
              <input aria-label="Item BoQ" placeholder="Item BoQ" value={e.boqCode} onChange={(x) => setE({ ...e, boqCode: x.target.value })} />
              <button className="pj-btn" disabled={busy}>Registar</button>
            </form>
            <form className="pj-form cs-form" aria-label="Previsão ETC" onSubmit={(ev) => { ev.preventDefault(); run(async () => {
              await api(`/projects/${projectId}/cost-forecasts`, { method: 'POST', body: { etc: dec(etc.etc), currency: cur, basis: etc.basis } }); setEtc({ etc: '', basis: '' })
            }, 'Previsão registada.') }}>
              <input aria-label="ETC" placeholder={`ETC (${cur})`} inputMode="decimal" required value={etc.etc} onChange={(x) => setEtc({ ...etc, etc: x.target.value })} />
              <input aria-label="Base da previsão" placeholder="Base da previsão" required minLength={3} value={etc.basis} onChange={(x) => setEtc({ ...etc, basis: x.target.value })} />
              <button className="pj-btn" disabled={busy}>Registar ETC</button>
            </form></>}
          {entries.length > 0 && <div className="bq-scroll"><table className="pj-table bq-table">
            <thead><tr><th>Data</th><th>Tipo</th><th>Descrição</th><th>Fornecedor</th><th>Item</th><th className="num">Valor</th>{s.canWrite && <th />}</tr></thead>
            <tbody>{entries.map((x) => (
              <tr key={x.id} className={x.reversed || x.reverses_id ? 'cs-rev' : ''}><td>{x.entry_date}</td><td>{KIND[x.kind]}</td><td>{x.description}{x.reference ? ` (${x.reference})` : ''}</td>
                <td>{x.counterparty ?? ''}</td><td>{x.boq_code ?? ''}</td><td className="num">{fmt(x.amount, 2)}</td>
                {s.canWrite && <td>{!x.reversed && !x.reverses_id && <button type="button" className="pj-link" disabled={busy} onClick={() => {
                  const reason = window.prompt('Motivo do estorno'); if (reason && reason.trim().length >= 3) run(() => api(`/cost-entries/${x.id}/reverse`, { method: 'POST', body: { reason } }), 'Lançamento estornado.')
                }}>Estornar</button>}</td>}</tr>))}</tbody></table></div>}
        </section>
      </>}
    </div>
  )
}
