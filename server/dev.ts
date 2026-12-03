// Local dev API on :8787 with persistent embedded Postgres (.data/). Not for production.
import { serve } from '@hono/node-server'
import { mkdirSync, existsSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { createApp } from './app'
import { migrate, type Db, type Q } from './db/client'
import { LocalDiskStorage } from './storage/storage'
import { assertSecret } from './auth/token'

const dir = '.data/pg'
const fresh = !existsSync(dir)
mkdirSync('.data', { recursive: true })
const pg = new PGlite(dir)
const wrap = (c: { query: (s: string, p?: unknown[]) => Promise<{ rows: unknown[] }> }): Q => ({
  query: async (s, p) => ({ rows: (await c.query(s, p)).rows as never[] }) })
const db: Db = { ...wrap(pg), exec: async (s) => { await pg.exec(s) }, tx: (fn) => pg.transaction((t) => fn(wrap(t))) }
if (fresh) await migrate(db)

const secret = assertSecret(process.env.AGZ_AUTH_SECRET)
serve({ fetch: createApp({ db, storage: new LocalDiskStorage('.data/storage'), secret }).fetch, port: 8787 })
console.log('Agoramoz API dev → http://localhost:8787/api/v1')
