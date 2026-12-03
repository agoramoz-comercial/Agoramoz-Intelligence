import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { api, ApiError } from '../../lib/api'

const NA = 'NÃO DISPONÍVEL'
interface Ver { id: string; version_no: number; currency: string; status: string; items: number; total: string; created_by_name: string; approved_by_name: string | null }
interface Item { id: string; chapter: string; code: string; description: string; unit: string; quantity: string; unit_price: string; amount: string }
interface VerDetail extends Ver { items: never; notes: string | null; chapters: { chapter: string; subtotal: string }[]; budget: { note: string }; canEdit: boolean; canApprove: boolean }
interface Meas { id: string; code: string; period_start: string; period_end: string; status: string; currency: string; gross: string; created_by_name: string; version_no: number }
interface Row { item_id: string; chapter: string; code: string; description: string; unit: string; contracted: string; unit_price: string; previous: string; period: string; cumulative: string; balance: string; amount: string }
interface MeasDetail extends Meas { timezone: string; rows: Row[]; totals: Record<string, string>; allowed: string[]; canEdit: boolean }

const msg = (e: unknown) => e instanceof ApiError ? e.message : 'Erro inesperado.'
const VST: Record<string, [string, string]> = { DRAFT: ['Rascunho', ''], CURRENT: ['Em vigor', 'st-CLOSED'], SUPERSEDED: ['Substituída', 'st-VOID'],
  SUBMITTED: ['Submetida', 'st-ANSWERED'], APPROVED: ['Aprovada', 'st-CLOSED'], RETURNED: ['Devolvida', 'st-OPEN'] }
const St = ({ s }: { s: string }) => <span className={`rfi-st ${VST[s]?.[1] ?? ''}`}>{VST[s]?.[0] ?? s}</span>
/** Formats a decimal string with thousands separators without ever converting it to a float. */
export const fmt = (v: string, dp?: number) => {
  if (v === NA) return NA
  const neg = v.startsWith('-'), [i, f = ''] = v.replace('-', '').split('.')
  let frac = dp === undefined ? f.replace(/0+$/, '') : f.padEnd(dp, '0').slice(0, dp)
  if (dp === undefined && !frac) frac = ''
  return (neg ? '−' : '') + i.replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + (frac ? ',' + frac : '')
}
const money = (v: string, cur: string) => v === NA ? NA : `${fmt(v, 2)} ${cur}`
const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Africa/Maputo'

export default function Boq({ projectId }: { projectId: string }) {
  const [view, setView] = useState<'map' | 'meas'>('map')
  return (
    <div className="pj-pane">
      <div className="bq-switch" role="group" aria-label="Vista">
        <button type="button" aria-pressed={view === 'map'} onClick={() => setView('map')}>Mapa de quantidades</button>
        <button type="button" aria-pressed={view === 'meas'} onClick={() => setView('meas')}>Medições</button>
      </div>
      {view === 'map' ? <BoqMap projectId={projectId} /> : <Measurements projectId={projectId} />}
    </div>
  )
}

function useRunner(load: () => unknown) {
  const [err, setErr] = useState(''), [ok, setOk] = useState(''), [busy, setBusy] = useState(false)
  const run = async (fn: () => Promise<unknown>, done: string) => {
    setErr(''); setOk(''); setBusy(true)
    try { await fn(); setOk(done); await load() } catch (e) { setErr(msg(e)) } finally { setBusy(false) }
  }
  return { err, ok, busy, run, setErr }
}

function BoqMap({ projectId }: { projectId: string }) {
  const [list, setList] = useState<Ver[] | null>(null), [sel, setSel] = useState<VerDetail | null>(null)
  const [currency, setCurrency] = useState('MZN')
  const [f, setF] = useState({ chapter: '', code: '', description: '', unit: '', quantity: '', unitPrice: '' })
  const load = useCallback(async () => {
    const r = await api<{ data: Ver[] }>(`/projects/${projectId}/boq`); setList(r.data)
    const pick = sel?.id ?? (r.data.find((v) => v.status === 'DRAFT') ?? r.data.find((v) => v.status === 'CURRENT'))?.id
    setSel(pick ? await api<VerDetail>(`/boq/${pick}`) : null)
  }, [projectId, sel?.id])
  const { err, ok, busy, run, setErr } = useRunner(load)
  useEffect(() => { load().catch((e) => setErr(msg(e))) }, [projectId]) // eslint-disable-line react-hooks/exhaustive-deps

  const newRev = () => run(async () => {
    const hasCurrent = list?.some((v) => v.status === 'CURRENT')
    const r = await api<{ id: string }>(`/projects/${projectId}/boq`, { method: 'POST', body: hasCurrent ? {} : { currency } })
    setSel(await api<VerDetail>(`/boq/${r.id}`))
  }, 'Revisão criada em rascunho.')
  const addItem = (e: FormEvent) => { e.preventDefault(); if (!sel) return
    run(async () => { await api(`/boq/${sel.id}/items`, { method: 'POST', body: { ...f, quantity: f.quantity.replace(',', '.'), unitPrice: f.unitPrice.replace(',', '.') } })
      setF({ ...f, code: '', description: '', quantity: '', unitPrice: '' }) }, 'Item adicionado.') }
  const items = (sel?.items ?? []) as unknown as Item[]

  if (!list) return <p className="pj-muted">A carregar…</p>
  return (
    <>
      <div className="bq-vers">
        {list.map((v) => (
          <button key={v.id} type="button" className={sel?.id === v.id ? 'on' : ''} onClick={() => api<VerDetail>(`/boq/${v.id}`).then(setSel).catch((e) => setErr(msg(e)))}>
            Rev. {v.version_no} <St s={v.status} />
          </button>))}
        {!list.some((v) => v.status === 'DRAFT') && (
          <span className="bq-new">
            {!list.length && <select aria-label="Moeda" value={currency} onChange={(e) => setCurrency(e.target.value)}>{['MZN', 'USD', 'EUR', 'ZAR'].map((c) => <option key={c}>{c}</option>)}</select>}
            <button type="button" className="pj-btn" disabled={busy} onClick={newRev}>{list.length ? 'Nova revisão' : 'Criar mapa'}</button>
          </span>)}
      </div>
      {err && <p className="pj-err" role="alert">{err}</p>}{ok && <p className="pj-ok">{ok}</p>}
      {!sel ? <p className="pj-muted">Ainda não há mapa de quantidades neste projeto.</p> : (
        <>
          <h3>Mapa de quantidades — Rev. {sel.version_no} <St s={sel.status} /></h3>
          <p className="pj-muted">Moeda: {sel.currency} · Preparado por {sel.created_by_name}{sel.approved_by_name ? ` · Aprovado por ${sel.approved_by_name}` : ''}</p>
          <div className="bq-scroll"><table className="pj-table bq-table">
            <thead><tr><th>Código</th><th>Descrição</th><th>Un.</th><th className="num">Quantidade</th><th className="num">Preço unit.</th><th className="num">Valor</th>{sel.canEdit && <th />}</tr></thead>
            <tbody>{sel.chapters.map((c) => [
              <tr key={c.chapter} className="bq-ch"><td colSpan={5}>{c.chapter}</td><td className="num">{money(c.subtotal, sel.currency)}</td>{sel.canEdit && <td />}</tr>,
              ...items.filter((i) => i.chapter === c.chapter).map((i) => (
                <tr key={i.id}><td>{i.code}</td><td>{i.description}</td><td>{i.unit}</td><td className="num">{fmt(i.quantity)}</td>
                  <td className="num">{fmt(i.unit_price, 2)}</td><td className="num">{fmt(i.amount, 2)}</td>
                  {sel.canEdit && <td><button type="button" className="pj-link" aria-label={`Remover ${i.code}`} disabled={busy}
                    onClick={() => run(() => api(`/boq/${sel.id}/items/${i.id}`, { method: 'DELETE' }), 'Item removido do rascunho.')}>Remover</button></td>}</tr>))])}
            </tbody>
            <tfoot><tr><td colSpan={5}>Total dos itens</td><td className="num">{money(sel.total, sel.currency)}</td>{sel.canEdit && <td />}</tr>
              {['Indiretos', 'Contingência', 'Impostos aplicáveis', 'Orçamento total'].map((k) => <tr key={k} className="bq-na"><td colSpan={5}>{k}</td><td className="num">{NA}</td>{sel.canEdit && <td />}</tr>)}</tfoot>
          </table></div>
          <p className="pj-muted">{sel.budget.note}</p>
          {sel.canEdit && (
            <form className="pj-form bq-item" onSubmit={addItem} aria-label="Novo item">
              <input aria-label="Capítulo" placeholder="Capítulo" required value={f.chapter} onChange={(e) => setF({ ...f, chapter: e.target.value })} />
              <input aria-label="Código" placeholder="Código" required value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} />
              <input aria-label="Descrição" placeholder="Descrição" required minLength={2} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
              <input aria-label="Unidade" placeholder="Un." required value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })} />
              <input aria-label="Quantidade" placeholder="Quantidade" inputMode="decimal" required pattern="\d+([.,]\d{1,4})?" value={f.quantity} onChange={(e) => setF({ ...f, quantity: e.target.value })} />
              <input aria-label="Preço unitário" placeholder="Preço unit." inputMode="decimal" required pattern="\d+([.,]\d{1,4})?" value={f.unitPrice} onChange={(e) => setF({ ...f, unitPrice: e.target.value })} />
              <button className="pj-btn" disabled={busy}>Adicionar item</button>
            </form>)}
          {sel.status === 'DRAFT' && (sel.canApprove
            ? <button type="button" className="pj-btn" disabled={busy} onClick={() => run(() => api(`/boq/${sel.id}/approve`, { method: 'POST' }), 'Revisão aprovada e em vigor.')}>Aprovar revisão</button>
            : <p className="pj-muted">A aprovação cabe a um gestor de projeto que não tenha preparado esta revisão.</p>)}
        </>)}
    </>
  )
}

function Measurements({ projectId }: { projectId: string }) {
  const [list, setList] = useState<Meas[] | null>(null), [sel, setSel] = useState<MeasDetail | null>(null)
  const [nf, setNf] = useState({ periodStart: '', periodEnd: '', retentionPct: '' }), [qty, setQty] = useState<Record<string, string>>({})
  const [reason, setReason] = useState<string | null>(null)
  const open = async (id: string) => { const d = await api<MeasDetail>(`/measurements/${id}`); setSel(d); setQty(Object.fromEntries(d.rows.map((r) => [r.item_id, r.period === '0.0000' ? '' : fmt(r.period).replace(/ /g, '')]))) }
  const load = useCallback(async () => {
    setList((await api<{ data: Meas[] }>(`/projects/${projectId}/measurements`)).data)
    if (sel) await open(sel.id)
  }, [projectId, sel?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const { err, ok, busy, run, setErr } = useRunner(load)
  useEffect(() => { load().catch((e) => setErr(msg(e))) }, [projectId]) // eslint-disable-line react-hooks/exhaustive-deps

  const create = (e: FormEvent) => { e.preventDefault(); run(async () => {
    const r = await api<{ id: string }>(`/projects/${projectId}/measurements`, { method: 'POST',
      body: { periodStart: nf.periodStart, periodEnd: nf.periodEnd, timezone: tz, ...(nf.retentionPct ? { retentionPct: nf.retentionPct.replace(',', '.') } : {}) } })
    await open(r.id)
  }, 'Medição criada.') }
  const saveLine = (r: Row) => { const v = (qty[r.item_id] ?? '').replace(',', '.') || '0'; if (v === r.period.replace(/\.?0+$/, '') || (v === '0' && r.period === '0.0000')) return
    run(() => api(`/measurements/${sel!.id}/lines/${r.item_id}`, { method: 'PUT', body: { quantity: v } }), `Quantidade de ${r.code} registada.`) }
  const act = (action: string, why?: string) => run(() => api(`/measurements/${sel!.id}/transitions`, { method: 'POST', body: { action, reason: why } }).then(() => setReason(null)),
    action === 'submit' ? 'Medição submetida.' : action === 'approve' ? 'Medição aprovada.' : 'Medição devolvida.')

  if (sel) return (
    <>
      <button type="button" className="pj-link" onClick={() => { setSel(null); load() }}>← Todas as medições</button>
      <h3>{sel.code} · {sel.period_start} a {sel.period_end} <St s={sel.status} /></h3>
      <p className="pj-muted">Mapa Rev. {sel.version_no} · {sel.currency} · Fuso {sel.timezone} · Medido por {sel.created_by_name}</p>
      {err && <p className="pj-err" role="alert">{err}</p>}{ok && <p className="pj-ok">{ok}</p>}
      <div className="bq-scroll"><table className="pj-table bq-table">
        <thead><tr><th>Código</th><th>Descrição</th><th>Un.</th><th className="num">Contratado</th><th className="num">Anterior</th><th className="num">Período</th>
          <th className="num">Acumulado</th><th className="num">Saldo</th><th className="num">Preço</th><th className="num">Valor</th></tr></thead>
        <tbody>{sel.rows.map((r) => (
          <tr key={r.item_id}><td>{r.code}</td><td>{r.description}</td><td>{r.unit}</td><td className="num">{fmt(r.contracted)}</td><td className="num">{fmt(r.previous)}</td>
            <td className="num">{sel.canEdit
              ? <input className="bq-qty" aria-label={`Quantidade do período ${r.code}`} inputMode="decimal" value={qty[r.item_id] ?? ''}
                  onChange={(e) => setQty({ ...qty, [r.item_id]: e.target.value })} onBlur={() => saveLine(r)} onKeyDown={(e) => { if (e.key === 'Enter') saveLine(r) }} />
              : fmt(r.period)}</td>
            <td className="num">{fmt(r.cumulative)}</td><td className="num">{fmt(r.balance)}</td><td className="num">{fmt(r.unit_price, 2)}</td><td className="num">{fmt(r.amount, 2)}</td></tr>))}
        </tbody></table></div>
      <dl className="bq-totals">
        <dt>Valor bruto do período</dt><dd>{money(sel.totals.gross, sel.currency)}</dd>
        <dt>Retenção {sel.totals.retentionPct === NA ? '' : `(${fmt(sel.totals.retentionPct)} %)`}</dt><dd>{money(sel.totals.retention, sel.currency)}</dd>
        <dt>Impostos</dt><dd>{NA}</dd><dt>Adiantamentos</dt><dd>{NA}</dd><dt>Outras deduções</dt><dd>{NA}</dd>
        <dt>Líquido antes de impostos</dt><dd>{money(sel.totals.netBeforeTaxes, sel.currency)}</dd>
      </dl>
      <div className="pj-actions">
        {sel.allowed.includes('submit') && <button type="button" className="pj-btn" disabled={busy} onClick={() => act('submit')}>Submeter medição</button>}
        {sel.allowed.includes('approve') && <button type="button" className="pj-btn" disabled={busy} onClick={() => act('approve')}>Aprovar medição</button>}
        {sel.allowed.includes('return') && reason === null && <button type="button" className="pj-btn ghost" disabled={busy} onClick={() => setReason('')}>Devolver</button>}
        {sel.status === 'SUBMITTED' && !sel.allowed.includes('approve') && <p className="pj-muted">A aprovação cabe a um gestor de projeto que não tenha feito a medição.</p>}
      </div>
      {reason !== null && (
        <form className="pj-form" onSubmit={(e) => { e.preventDefault(); act('return', reason) }}>
          <textarea aria-label="Motivo da devolução" required value={reason} onChange={(e) => setReason(e.target.value)} />
          <button className="pj-btn" disabled={busy}>Confirmar devolução</button>
        </form>)}
    </>
  )
  if (!list) return <p className="pj-muted">A carregar…</p>
  return (
    <>
      {err && <p className="pj-err" role="alert">{err}</p>}{ok && <p className="pj-ok">{ok}</p>}
      <form className="pj-form bq-new-m" onSubmit={create} aria-label="Nova medição">
        <label>Início do período<input type="date" required value={nf.periodStart} onChange={(e) => setNf({ ...nf, periodStart: e.target.value })} /></label>
        <label>Fim do período<input type="date" required value={nf.periodEnd} onChange={(e) => setNf({ ...nf, periodEnd: e.target.value })} /></label>
        <label>Retenção % (opcional)<input inputMode="decimal" placeholder="não configurada" value={nf.retentionPct} onChange={(e) => setNf({ ...nf, retentionPct: e.target.value })} /></label>
        <button className="pj-btn" disabled={busy}>Nova medição</button>
      </form>
      {!list.length ? <p className="pj-muted">Ainda não há medições.</p> : (
        <table className="pj-table"><thead><tr><th>Código</th><th>Período</th><th>Rev.</th><th>Estado</th><th className="num">Valor bruto</th><th>Medido por</th></tr></thead>
          <tbody>{list.map((m) => (
            <tr key={m.id} className="pj-row" onClick={() => open(m.id).catch((e) => setErr(msg(e)))}>
              <td><button type="button" className="pj-link">{m.code}</button></td><td>{m.period_start} a {m.period_end}</td><td>{m.version_no}</td>
              <td><St s={m.status} /></td><td className="num">{money(m.gross, m.currency)}</td><td>{m.created_by_name}</td></tr>))}</tbody></table>)}
    </>
  )
}
