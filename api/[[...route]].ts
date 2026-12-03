// Vercel adapter — PREPARED, NOT DEPLOYED. Requires DATABASE_URL, AGZ_AUTH_SECRET, a durable object store
// (local disk is ephemeral on Vercel) and explicit Class-3 approval before publishing.
import { handle } from 'hono/vercel'
import { createApp } from '../server/app'
import { pgPoolDb } from '../server/db/client'
import { LocalDiskStorage } from '../server/storage/storage'
import { assertSecret } from '../server/auth/token'

const app = createApp({
  db: await pgPoolDb(process.env.DATABASE_URL ?? ''),
  storage: new LocalDiskStorage(process.env.AGZ_STORAGE_DIR ?? '/tmp/agz-storage'),
  secret: assertSecret(process.env.AGZ_AUTH_SECRET),
})
export default handle(app)
