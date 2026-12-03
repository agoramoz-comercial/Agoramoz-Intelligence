import { MIGRATIONS } from './migrations.js'

export interface Q {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>
}
export interface Db extends Q {
  exec(sql: string): Promise<void>
  tx<T>(fn: (q: Q) => Promise<T>): Promise<T>
}

/** node-postgres pool — production (DATABASE_URL). */
export async function pgPoolDb(connectionString: string): Promise<Db> {
  const { default: pg } = await import('pg')
  const pool = new pg.Pool({ connectionString, max: 5, ssl: /localhost|127\.0\.0\.1/.test(connectionString) ? undefined : { rejectUnauthorized: true } })
  return {
    query: async (s, p) => ({ rows: (await pool.query(s, p as unknown[])).rows }),
    exec: async (s) => { await pool.query(s) },
    async tx(fn) {
      const c = await pool.connect()
      try {
        await c.query('BEGIN')
        const r = await fn({ query: async (s, p) => ({ rows: (await c.query(s, p as unknown[])).rows }) })
        await c.query('COMMIT')
        return r
      } catch (e) {
        await c.query('ROLLBACK')
        throw e
      } finally {
        c.release()
      }
    },
  }
}

/** Tracked, idempotent, serialized (advisory lock) — safe to call on every cold start. */
export async function migrate(db: Db) {
  await db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (id text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`)
  await db.tx(async (q) => {
    await q.query(`SELECT pg_advisory_xact_lock(727274)`)
    const done = new Set((await q.query<{ id: string }>(`SELECT id FROM schema_migrations`)).rows.map((r) => r.id))
    for (const m of MIGRATIONS) {
      if (done.has(m.id)) continue
      for (const stmt of splitSql(m.sql)) await q.query(stmt)
      await q.query(`INSERT INTO schema_migrations (id) VALUES ($1)`, [m.id])
    }
  })
}

/** Split on top-level semicolons, respecting $$-quoted function bodies and -- comments. */
function splitSql(sql: string): string[] {
  const out: string[] = []; let cur = ''; let dollar = false
  for (const line of sql.split('\n')) {
    if (!dollar && line.trim().startsWith('--')) continue
    cur += line + '\n'
    if ((line.match(/\$\$/g) ?? []).length % 2 === 1) dollar = !dollar
    if (!dollar && line.trim().endsWith(';')) { out.push(cur.trim()); cur = '' }
  }
  if (cur.trim()) out.push(cur.trim())
  return out
}
