// Local dev API on :8787 with persistent embedded Postgres (.data/). Not for production.
import { serve } from '@hono/node-server'
import { mkdirSync } from 'node:fs'
import { createApp } from './app.js'
import { migrate } from './db/client.js'
import { pgliteDb } from './db/pglite.js'
import { LocalDiskStorage } from './storage/storage.js'
import { assertSecret } from './auth/token.js'

mkdirSync('.data', { recursive: true })
const db = await pgliteDb('.data/pg')
await migrate(db)
serve({ fetch: createApp({ db, storage: new LocalDiskStorage('.data/storage'), secret: assertSecret(process.env.AGZ_AUTH_SECRET) }).fetch, port: 8787 })
console.log('Agoramoz API dev → http://localhost:8787/api/v1')
