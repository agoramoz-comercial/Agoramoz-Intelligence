import { useCallback, useEffect, useState, type DragEvent, type FormEvent } from 'react'
import { api, upload, download, ApiError } from '../../lib/api'
import Rfis from './Rfis'
import DailyLogs from './DailyLogs'
import Quality from './Quality'
import Boq from './Boq'
import Costs from './Costs'
import Schedule from './Schedule'

interface Project { id: string; code: string; name: string; my_role?: string }
interface Doc { id: string; code: string; title: string; status: string; current_revision: number; filename: string; size_bytes: number; updated_at: string }

const msg = (e: unknown) => e instanceof ApiError ? e.message : 'Erro inesperado.'
const kb = (n: number) => n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB'

export default function Projects({ tenantKey }: { tenantKey: string }) {
  const [list, setList] = useState<Project[] | null>(null)
  const [open, setOpen] = useState<Project | null>(null)
  const [err, setErr] = useState('')
  const [f, setF] = useState({ code: '', name: '' })

  const load = useCallback(() => { setErr(''); api<{ data: Project[] }>('/projects').then((r) => setList(r.data)).catch((e) => setErr(msg(e))) }, [])
  useEffect(() => { setOpen(null); setList(null); load() }, [load, tenantKey])

  const create = async (e: FormEvent) => {
    e.preventDefault(); setErr('')
    try { await api('/projects', { method: 'POST', body: { code: f.code.trim().toUpperCase(), name: f.name.trim() } }); setF({ code: '', name: '' }); load() }
    catch (x) { setErr(msg(x)) }
  }

  if (open) return <ProjectView p={open} back={() => setOpen(null)} />
  return (
    <div className="panel">
      <h2>Projetos</h2>
      <form className="pj-form" onSubmit={create}>
        <input aria-label="Código" placeholder="Código (ex.: OBR-001)" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} pattern="[A-Za-z0-9][A-Za-z0-9-]{1,31}" required />
        <input aria-label="Nome" placeholder="Nome do projeto" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required minLength={2} />
        <button type="submit">Criar projeto</button>
      </form>
      {err && <p className="pj-err" role="alert">{err}</p>}
      {!list ? <p className="pj-muted">A carregar…</p> : list.length === 0 ? <p className="pj-muted">Ainda não há projetos nesta organização.</p> : (
        <ul className="pj-list">{list.map((p) => (
          <li key={p.id}><button type="button" onClick={() => setOpen(p)}><b>{p.code}</b><span>{p.name}</span><em>{p.my_role ?? ''}</em></button></li>
        ))}</ul>
      )}
    </div>
  )
}

function ProjectView({ p, back }: { p: Project; back: () => void }) {
  const [tab, setTab] = useState<'docs' | 'rfis' | 'logs' | 'qa' | 'boq' | 'costs' | 'plan'>('docs')
  return (
    <div className="panel">
      <h2><button type="button" className="pj-back" onClick={back} aria-label="Voltar">←</button> {p.code} · {p.name}</h2>
      <div className="pj-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'docs'} onClick={() => setTab('docs')}>Documentos</button>
        <button type="button" role="tab" aria-selected={tab === 'rfis'} onClick={() => setTab('rfis')}>RFIs</button>
        <button type="button" role="tab" aria-selected={tab === 'logs'} onClick={() => setTab('logs')}>Diário</button>
        <button type="button" role="tab" aria-selected={tab === 'qa'} onClick={() => setTab('qa')}>Qualidade</button>
        <button type="button" role="tab" aria-selected={tab === 'boq'} onClick={() => setTab('boq')}>BoQ e medições</button>
        <button type="button" role="tab" aria-selected={tab === 'costs'} onClick={() => setTab('costs')}>Custos</button>
        <button type="button" role="tab" aria-selected={tab === 'plan'} onClick={() => setTab('plan')}>Cronograma</button>
      </div>
      {tab === 'docs' ? <ProjectDocs p={p} /> : tab === 'rfis' ? <Rfis projectId={p.id} /> : tab === 'logs' ? <DailyLogs projectId={p.id} /> : tab === 'qa' ? <Quality projectId={p.id} /> : tab === 'boq' ? <Boq projectId={p.id} /> : tab === 'costs' ? <Costs projectId={p.id} /> : <Schedule projectId={p.id} />}
    </div>
  )
}

function ProjectDocs({ p }: { p: Project }) {
  const [docs, setDocs] = useState<Doc[] | null>(null)
  const [err, setErr] = useState(''), [ok, setOk] = useState(''), [busy, setBusy] = useState(false), [drag, setDrag] = useState(false)
  const [meta, setMeta] = useState({ code: '', title: '' })
  const [file, setFile] = useState<File | null>(null)
  const [ver, setVer] = useState<{ doc: Doc; reason: string; file: File | null } | null>(null)

  const load = useCallback(() => api<{ data: Doc[] }>(`/projects/${p.id}/documents`).then((r) => setDocs(r.data)).catch((e) => setErr(msg(e))), [p.id])
  useEffect(() => { load() }, [load])

  const run = async (fn: () => Promise<unknown>, done: string) => {
    setErr(''); setOk(''); setBusy(true)
    try { await fn(); setOk(done); load() } catch (e) { setErr(msg(e)) } finally { setBusy(false) }
  }
  const submit = (e: FormEvent) => {
    e.preventDefault(); if (!file) return setErr('Escolha um ficheiro.')
    const fd = new FormData(); fd.append('file', file); fd.append('code', meta.code.trim().toUpperCase()); fd.append('title', meta.title.trim())
    run(() => upload(`/projects/${p.id}/documents`, fd), 'Documento carregado (revisão 1).').then(() => { setFile(null); setMeta({ code: '', title: '' }) })
  }
  const submitVer = (e: FormEvent) => {
    e.preventDefault(); if (!ver?.file) return setErr('Escolha o ficheiro da nova revisão.')
    const fd = new FormData(); fd.append('file', ver.file); fd.append('reason', ver.reason.trim())
    run(() => upload(`/documents/${ver.doc.id}/versions`, fd), `Nova revisão de ${ver.doc.code} publicada.`).then(() => setVer(null))
  }
  const onDrop = (e: DragEvent) => { e.preventDefault(); setDrag(false); const x = e.dataTransfer.files[0]; if (x) setFile(x) }

  return (
    <div className="pj-pane">
      <form className="pj-form" onSubmit={submit}>
        <label className={'pj-drop' + (drag ? ' on' : '')} onDragOver={(e) => { e.preventDefault(); setDrag(true) }} onDragLeave={() => setDrag(false)} onDrop={onDrop}>
          <input type="file" accept=".pdf,.png,.jpg,.jpeg,.xlsx,.docx" onChange={(e) => setFile(e.target.files?.[0] ?? null)} hidden />
          {file ? `${file.name} · ${kb(file.size)}` : 'Arraste um ficheiro ou clique (PDF, PNG, JPG, XLSX, DOCX)'}
        </label>
        <input aria-label="Código do documento" placeholder="Código (ex.: DES-ARQ-001)" value={meta.code} onChange={(e) => setMeta({ ...meta, code: e.target.value })} required />
        <input aria-label="Título" placeholder="Título" value={meta.title} onChange={(e) => setMeta({ ...meta, title: e.target.value })} required />
        <button type="submit" disabled={busy}>{busy ? 'A enviar…' : 'Carregar documento'}</button>
      </form>
      {err && <p className="pj-err" role="alert">{err}</p>}
      {ok && <p className="pj-ok" role="status">{ok}</p>}
      {ver && (
        <form className="pj-form" onSubmit={submitVer}>
          <b>Nova revisão de {ver.doc.code}</b>
          <input type="file" aria-label="Ficheiro" accept=".pdf,.png,.jpg,.jpeg,.xlsx,.docx" onChange={(e) => setVer({ ...ver, file: e.target.files?.[0] ?? null })} required />
          <input aria-label="Motivo" placeholder="Motivo da revisão" value={ver.reason} onChange={(e) => setVer({ ...ver, reason: e.target.value })} required minLength={3} />
          <button type="submit" disabled={busy}>Publicar revisão</button>
          <button type="button" onClick={() => setVer(null)}>Cancelar</button>
        </form>
      )}
      {!docs ? <p className="pj-muted">A carregar…</p> : docs.length === 0 ? <p className="pj-muted">Sem documentos neste projeto.</p> : (
        <table className="pj-table"><thead><tr><th>Código</th><th>Título</th><th>Rev.</th><th>Estado</th><th>Ficheiro</th><th /></tr></thead>
          <tbody>{docs.map((d) => (
            <tr key={d.id}><td>{d.code}</td><td>{d.title}</td><td>{d.current_revision}</td><td>{d.status}</td><td>{d.filename} · {kb(d.size_bytes)}</td>
              <td><button type="button" onClick={() => download(`/documents/${d.id}/versions/${d.current_revision}/download`, d.filename).catch((e) => setErr(msg(e)))}>Descarregar</button>
                <button type="button" onClick={() => setVer({ doc: d, reason: '', file: null })}>Nova revisão</button></td></tr>
          ))}</tbody></table>
      )}
    </div>
  )
}
