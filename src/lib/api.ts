// Agoramoz API client. Token lives in sessionStorage (cleared when the tab closes); server is the authority.
export interface Session {
  token: string
  expiresAt: string
  user: { id: string; email: string; name: string }
  tenant: { id: string; name: string; role: string }
}
export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: Record<string, unknown>) { super(message) }
}

const BASE = (import.meta.env.VITE_API_URL ?? '') + '/api/v1'
const KEY = 'agz-session'

export const session = {
  get(): Session | null {
    try {
      const s = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as Session | null
      return s && new Date(s.expiresAt) > new Date() ? s : null
    } catch { return null }
  },
  set(s: Session) { try { sessionStorage.setItem(KEY, JSON.stringify(s)) } catch { /* private mode */ } },
  clear() { try { sessionStorage.removeItem(KEY) } catch { /* ignore */ } },
}

export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const s = session.get()
  let res: Response
  try {
    res = await fetch(BASE + path, {
      method: init.method ?? 'GET',
      headers: { ...(init.body ? { 'content-type': 'application/json' } : {}), ...(s ? { authorization: `Bearer ${s.token}` } : {}) },
      body: init.body ? JSON.stringify(init.body) : undefined,
    })
  } catch {
    throw new ApiError(0, 'NETWORK', 'Sem ligação ao servidor. Verifique a sua ligação e tente novamente.')
  }
  const data = await res.json().catch(() => null)
  if (!res.ok) {
    const e = data?.error ?? {}
    if (res.status === 401 && s) session.clear()
    throw new ApiError(res.status, e.code ?? 'HTTP_' + res.status, e.message ?? 'Erro inesperado.', e.details)
  }
  return data as T
}

export const auth = {
  async login(email: string, password: string): Promise<Session> {
    try {
      return session.set(await api<Session>('/auth/login', { method: 'POST', body: { email, password } })), session.get()!
    } catch (e) {
      // Several organizations: pick the first (alphabetical) for now; a selector comes with the org switcher.
      const list = e instanceof ApiError && e.code === 'TENANT_SELECTION_REQUIRED' ? (e.details?.tenants as { id: string }[]) : null
      if (!list?.length) throw e
      const s = await api<Session>('/auth/login', { method: 'POST', body: { email, password, tenantId: list[0].id } })
      session.set(s)
      return s
    }
  },
  signup: (b: { name: string; email: string; company: string; password: string }) =>
    api<Session>('/auth/signup', { method: 'POST', body: b }).then((s) => (session.set(s), s)),
  forgot: (email: string) => api<{ accepted: boolean }>('/auth/forgot', { method: 'POST', body: { email } }),
  me: () => api<Pick<Session, 'user' | 'tenant'>>('/auth/me'),
  logout: () => session.clear(),
}

/** Multipart upload (browser sets the boundary). */
export async function upload<T>(path: string, form: FormData): Promise<T> {
  const s = session.get()
  let res: Response
  try { res = await fetch(BASE + path, { method: 'POST', headers: s ? { authorization: `Bearer ${s.token}` } : {}, body: form }) }
  catch { throw new ApiError(0, 'NETWORK', 'Sem ligação ao servidor.') }
  const data = await res.json().catch(() => null)
  if (!res.ok) { const e = data?.error ?? {}; if (res.status === 401) session.clear(); throw new ApiError(res.status, e.code ?? 'HTTP_' + res.status, e.message ?? 'Erro inesperado.') }
  return data as T
}

/** Authenticated download: fetch → blob → temporary object URL. */
export async function download(path: string, filename: string) {
  const s = session.get()
  const res = await fetch(BASE + path, { headers: s ? { authorization: `Bearer ${s.token}` } : {} })
  if (!res.ok) throw new ApiError(res.status, 'DOWNLOAD_FAILED', 'Não foi possível descarregar o ficheiro.')
  const url = URL.createObjectURL(await res.blob())
  const a = document.createElement('a'); a.href = url; a.download = filename; a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export interface Org { id: string; name: string; role: string }
export const orgs = {
  list: () => api<{ data: Org[] }>('/auth/tenants').then((r) => r.data),
  switch: (tenantId: string) => api<Session>('/auth/switch', { method: 'POST', body: { tenantId } }).then((s) => (session.set(s), s)),
}

/** Authenticated fetch → object URL (for image thumbnails). Caller revokes. */
export async function blobUrl(path: string): Promise<string> {
  const s = session.get()
  const res = await fetch(BASE + path, { headers: s ? { authorization: `Bearer ${s.token}` } : {} })
  if (!res.ok) throw new ApiError(res.status, 'FETCH_FAILED', 'Não foi possível carregar o ficheiro.')
  return URL.createObjectURL(await res.blob())
}
