import { AsyncLocalStorage } from 'node:async_hooks'
// Request-local authorization context. Never derive tenancy from an opponent number.
export const requestContext = new AsyncLocalStorage()
