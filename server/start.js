import { loadEnv } from './env.js'
import { persistenceEnabled, restoreDurableState } from './persistence.js'
loadEnv()
if (Boolean(process.env.RECOVERY_URL) !== Boolean(process.env.RECOVERY_KEY)) {
  throw new Error('Both RECOVERY_URL and RECOVERY_KEY are required for durable storage')
}
if (Boolean(process.env.SUPABASE_URL) !== Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY)) {
  throw new Error('Both SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required for durable storage')
}
if (process.env.NODE_ENV === 'production' && !persistenceEnabled()) {
  throw new Error('Production requires durable recovery storage before accepting requests')
}
await restoreDurableState()
await import('./index.js')
