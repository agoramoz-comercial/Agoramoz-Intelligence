import { beforeAll, describe, expect, it } from 'vitest'
import { setup } from './helpers'

let t: Awaited<ReturnType<typeof setup>>
beforeAll(async () => { t = await setup() })
const post = (path: string, body: unknown, ip = '1.1.1.1') =>
  t.app.request(`/api/v1${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': ip }, body: JSON.stringify(body) })

describe('AGZ-S1 auth', () => {
  const acc = { name: 'Gerson', email: 'G@Obra.mz', company: 'Obras Lda', password: 'Segura123!' }
  it('signup creates tenant + owner and returns a working session', async () => {
    const r = await post('/auth/signup', acc)
    expect(r.status).toBe(201)
    const s = await r.json()
    expect(s.tenant.role).toBe('TENANT_OWNER')
    const me = await t.call(s.token, 'GET', '/auth/me')
    expect(me.json.user.email).toBe('g@obra.mz')
    expect((await t.call(s.token, 'POST', '/projects', { code: 'P-1', name: 'Primeira obra' })).status).toBe(201)
  })
  it('password is stored hashed (scrypt), never plain', async () => {
    const { rows } = await t.db.query<{ password_hash: string }>(`SELECT password_hash FROM users WHERE email='g@obra.mz'`)
    expect(rows[0].password_hash).toMatch(/^scrypt\$/)
    expect(rows[0].password_hash).not.toContain('Segura123!')
  })
  it('duplicate signup gives generic error (no enumeration)', async () => {
    const r = await post('/auth/signup', acc)
    expect(r.status).toBe(409)
    expect((await r.json()).error.message).not.toMatch(/existe|registado/i)
  })
  it('weak password rejected', async () => {
    expect((await post('/auth/signup', { ...acc, email: 'x@y.mz', password: 'abcdefgh' })).status).toBe(422)
  })
  it('login ok → token; wrong password and unknown user give the same 401', async () => {
    const ok = await post('/auth/login', { email: 'g@obra.mz', password: 'Segura123!' })
    expect(ok.status).toBe(200)
    const a = await post('/auth/login', { email: 'g@obra.mz', password: 'errada' }, '2.2.2.2')
    const b = await post('/auth/login', { email: 'ninguem@obra.mz', password: 'errada' }, '2.2.2.2')
    expect(a.status).toBe(401); expect(b.status).toBe(401)
    expect((await a.json()).error.code).toBe((await b.json()).error.code)
  })
  it('legacy demo credentials admin/admin01 do not work', async () => {
    expect((await post('/auth/login', { email: 'admin', password: 'admin01' })).status).toBe(422)
  })
  it('brute force is throttled after 5 attempts', async () => {
    let last = 0
    for (let i = 0; i < 6; i++) last = (await post('/auth/login', { email: 'g@obra.mz', password: 'x' + i }, '9.9.9.9')).status
    expect(last).toBe(429)
  })
  it('login and failed login are audited', async () => {
    const { rows } = await t.db.query<{ action: string }>(`SELECT action FROM audit_events WHERE action LIKE 'LOGIN_%'`)
    const acts = rows.map((r) => r.action)
    expect(acts).toContain('LOGIN_SUCCEEDED'); expect(acts).toContain('LOGIN_FAILED')
  })
  it('user in several tenants must pick one; cannot pick a foreign tenant', async () => {
    const s = await (await post('/auth/login', { email: 'g@obra.mz', password: 'Segura123!' }, '3.3.3.3')).json()
    await t.call(s.token, 'POST', '/tenant/members', { email: 'multi@obra.mz', name: 'Multi', role: 'MEMBER' })
    await t.call(t.tokA, 'POST', '/tenant/members', { email: 'multi@obra.mz', name: 'Multi', role: 'MEMBER' })
    await t.db.query(`UPDATE users SET password_hash=(SELECT password_hash FROM users WHERE email='g@obra.mz') WHERE email='multi@obra.mz'`)
    const r = await post('/auth/login', { email: 'multi@obra.mz', password: 'Segura123!' }, '4.4.4.4')
    expect(r.status).toBe(409)
    expect((await r.json()).error.details.tenants).toHaveLength(2)
    expect((await post('/auth/login', { email: 'multi@obra.mz', password: 'Segura123!', tenantId: t.B.tenantId }, '4.4.4.4')).status).toBe(409)
    expect((await post('/auth/login', { email: 'multi@obra.mz', password: 'Segura123!', tenantId: t.A.tenantId }, '4.4.4.4')).status).toBe(200)
  })
})
