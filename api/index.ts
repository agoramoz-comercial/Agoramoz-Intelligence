// Production API entry (Vercel Function). All /api/* requests are rewritten here (vercel.json).
import { handle } from 'hono/vercel'
import { createApp } from '../server/app.js'
import { migrate, pgPoolDb } from '../server/db/client.js'
import { VercelBlobStorage } from '../server/storage/blob.js'
import { assertSecret } from '../server/auth/token.js'

const url = process.env.DATABASE_URL ?? process.env.POSTGRES_URL
if (!url) throw new Error('DATABASE_URL not configured')
const db = await pgPoolDb(url)
await migrate(db)
const app = createApp({ db, storage: new VercelBlobStorage(), secret: assertSecret(process.env.AGZ_AUTH_SECRET) })
export default handle(app)
