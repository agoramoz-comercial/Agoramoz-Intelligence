import { useEffect, useState, type FormEvent } from 'react'
import { upload, download, blobUrl, ApiError } from '../../lib/api'

export interface Att { id: string; kind: 'PHOTO' | 'FILE'; filename: string; size_bytes: number; caption: string | null; taken_at: string | null; uploaded_by_name: string; created_at: string }
const fmt = (d: string | null) => d ? new Date(d).toLocaleString('pt-PT', { dateStyle: 'short', timeStyle: 'short' }) : 'NÃO DISPONÍVEL'

function Thumb({ a }: { a: Att }) {
  const [src, setSrc] = useState('')
  useEffect(() => { let u = ''; blobUrl(`/attachments/${a.id}/download?inline=1`).then((x) => setSrc((u = x))).catch(() => setSrc('')); return () => { if (u) URL.revokeObjectURL(u) } }, [a.id])
  return src ? <img src={src} alt={a.caption ?? a.filename} loading="lazy" /> : <div className="att-ph" aria-hidden>…</div>
}

/** Attachment gallery + uploader. `canAdd` comes from the server-computed state; the server re-checks on upload. */
export default function Attachments({ items, endpoint, canAdd, photosOnly, onAdded }: { items: Att[]; endpoint: string; canAdd: boolean; photosOnly?: boolean; onAdded: () => void }) {
  const [file, setFile] = useState<File | null>(null), [caption, setCaption] = useState(''), [taken, setTaken] = useState('')
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false), [k, setK] = useState(0)
  const submit = async (e: FormEvent) => {
    e.preventDefault(); if (!file) return setErr('Escolha um ficheiro.')
    const fd = new FormData(); fd.append('file', file); if (caption.trim()) fd.append('caption', caption.trim())
    if (taken) fd.append('takenAt', new Date(taken).toISOString())
    setErr(''); setBusy(true)
    try { await upload(endpoint, fd); setFile(null); setCaption(''); setTaken(''); setK((x) => x + 1); onAdded() } catch (x) { setErr(x instanceof ApiError ? x.message : 'Erro inesperado.') } finally { setBusy(false) }
  }
  return (
    <div className="att">
      {items.length === 0 ? <p className="pj-muted">{photosOnly ? 'Sem fotografias.' : 'Sem anexos.'}</p> : (
        <ul className="att-grid">{items.map((a) => (
          <li key={a.id}>
            {a.kind === 'PHOTO' ? <Thumb a={a} /> : <div className="att-file">📄</div>}
            <div className="att-cap"><b>{a.caption ?? a.filename}</b><span>{a.uploaded_by_name} · {a.kind === 'PHOTO' ? 'tirada ' + fmt(a.taken_at) : fmt(a.created_at)}</span>
              <button type="button" className="pj-link" onClick={() => download(`/attachments/${a.id}/download`, a.filename).catch((e) => setErr(e.message))}>Descarregar</button></div>
          </li>))}
        </ul>
      )}
      {canAdd && (
        <form className="pj-form" onSubmit={submit}>
          <input key={k} type="file" aria-label="Anexo" accept={photosOnly ? '.png,.jpg,.jpeg' : '.pdf,.png,.jpg,.jpeg,.xlsx,.docx'} onChange={(e) => setFile(e.target.files?.[0] ?? null)} required />
          <input aria-label="Legenda" placeholder="Legenda" value={caption} onChange={(e) => setCaption(e.target.value)} maxLength={300} />
          {photosOnly && <label className="pj-inline">Tirada em <input type="datetime-local" aria-label="Tirada em" value={taken} onChange={(e) => setTaken(e.target.value)} /></label>}
          <button type="submit" disabled={busy}>{busy ? 'A enviar…' : photosOnly ? 'Juntar foto' : 'Anexar'}</button>
        </form>
      )}
      {err && <p className="pj-err" role="alert">{err}</p>}
    </div>
  )
}
