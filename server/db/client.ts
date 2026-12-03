import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export interface Q {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>
}
export interface Db extends Q {
  exec(sql: string): Promise<void>
  tx<T>(fn: (q: Q) => Promise<T>): Promise<T>
}

/** PGlite (embedded Postgres) — local dev and tests. */
export async function pgliteDb(): Promise<Db> {
  const { PGlite } = await import('@electric-sql/pglite')
  const pg = new PGlite()
  const wrap = (c: { query: (s: string, p?: unknown[]) => Promise<{ rows: unknown[] }> }): Q => ({
    query: async (s, p) => ({ rows: (await c.query(s, p)).rows as never[] }),
  })
  return {
    ...wrap(pg),
    exec: async (s) => { await pg.exec(s) },
    tx: (fn) => pg.transaction((t) => fn(wrap(t))),
  }
}

/** node-postgres pool — production (DATABASE_URL). */
export async function pgPoolDb(connectionString: string): Promise<Db> {
  const { default: pg } = await import('pg')
  const pool = new pg.Pool({ connectionString })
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

export async function migrate(db: Db) {
  for (const m of ['0001_init.sql', '0002_auth.sql']) {
    await db.exec(readFileSync(fileURLToPath(new URL(`./migrations/${m}`, import.meta.url)), 'utf8'))
  }
}
