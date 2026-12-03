import type { Db, Q } from './client.js'

/** PGlite (embedded Postgres) — local dev and tests. */
export async function pgliteDb(dataDir?: string): Promise<Db> {
  const { PGlite } = await import('@electric-sql/pglite')
  const pg = new PGlite(dataDir)
  const wrap = (c: { query: (s: string, p?: unknown[]) => Promise<{ rows: unknown[] }> }): Q => ({
    query: async (s, p) => ({ rows: (await c.query(s, p)).rows as never[] }),
  })
  return {
    ...wrap(pg),
    exec: async (s) => { await pg.exec(s) },
    tx: (fn) => pg.transaction((t) => fn(wrap(t))),
  }
}

