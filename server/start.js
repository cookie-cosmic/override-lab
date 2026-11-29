import { loadEnv } from './env.js'
import { restoreDurableState } from './persistence.js'
loadEnv()
if (Boolean(process.env.SUPABASE_URL) !== Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY)) {
  throw new Error('Both SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required for durable storage')
}
await restoreDurableState()
await import('./index.js')
