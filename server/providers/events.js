import { createHash } from 'node:crypto'

const shared = new Map()
const delay = ms => new Promise(resolve => setTimeout(resolve, ms))
const BASE = 'https://events.vex.com/api/v2'

export class ProviderError extends Error {
  constructor(status, code) { super(`VEX Events HTTP ${status || 503}: ${code}`); this.status = status; this.code = code }
}

// One authenticated provider partition; tokens and upstream error bodies never enter diagnostics.
export class EventsProvider {
  constructor(token, { fetcher = fetch, sleep = delay, now = Date.now, timeoutMs = 12000, random = Math.random } = {}) {
    if (!token) throw new ProviderError(401, 'credentials_required')
    this.token = token; this.fetcher = fetcher; this.sleep = sleep; this.now = now; this.timeoutMs = timeoutMs; this.random = random
    const key = createHash('sha256').update(token).digest('hex')
    if (!shared.has(key)) {
      if (shared.size >= 64) shared.delete(shared.keys().next().value)
      shared.set(key, { pending: new Map(), cache: new Map(), active: 0, waiters: [], requests: 0, hits: 0, failures: 0, consecutiveFailures: 0, openUntil: 0, nextAt: 0, lastSuccess: null })
    }
    this.state = shared.get(key)
  }
  health() { const s = this.state; return { requests: s.requests, cacheHits: s.hits, failures: s.failures, lastSuccess: s.lastSuccess, circuit: s.openUntil > this.now() ? 'open' : 'closed' } }
  async get(pathname, params = {}) {
    if (!/^\/[a-z0-9/_-]+$/i.test(pathname)) throw new ProviderError(400, 'invalid_resource')
    const url = new URL(BASE + pathname)
    for (const [key, value] of Object.entries(params).sort(([a], [b]) => a.localeCompare(b))) {
      if (value == null || value === '') continue
      for (const item of Array.isArray(value) ? value : [value]) url.searchParams.append(key, item)
    }
    const key = url.toString(), state = this.state
    const hit = state.cache.get(key)
    if (hit && hit.expires > this.now()) { state.hits++; return structuredClone(hit.value) }
    if (state.pending.has(key)) { state.hits++; return structuredClone(await state.pending.get(key)) }
    const promise = this.boundedRequest(url).then(value => {
      state.cache.set(key, { value, expires: this.now() + 30000 })
      if (state.cache.size > 256) state.cache.delete(state.cache.keys().next().value)
      return value
    }).finally(() => state.pending.delete(key))
    state.pending.set(key, promise)
    return structuredClone(await promise)
  }
  async boundedRequest(url) {
    const state = this.state
    if (state.active >= 2) {
      if (state.waiters.length >= 128) throw new ProviderError(503, 'queue_full')
      await new Promise((resolve, reject) => {
        const admit = () => { clearTimeout(timer); resolve() }
        const timer = setTimeout(() => {
          const index = state.waiters.indexOf(admit)
          if (index >= 0) state.waiters.splice(index, 1)
          reject(new ProviderError(503, 'queue_timeout'))
        }, 10000)
        state.waiters.push(admit)
      })
    } else state.active++
    try { return await this.request(url) }
    finally { const next = state.waiters.shift(); if (next) next(); else state.active-- }
  }
  async request(url) {
    const state = this.state
    if (state.openUntil > this.now()) throw new ProviderError(503, 'circuit_open')
    let last = new ProviderError(503, 'upstream_unavailable')
    for (let attempt = 0; attempt < 4; attempt++) {
      const wait = Math.max(0, state.nextAt - this.now())
      state.nextAt = Math.max(this.now(), state.nextAt) + 150
      if (wait) await this.sleep(wait)
      state.requests++
      try {
        const response = await this.fetcher(url, { redirect: 'error', headers: { authorization: `Bearer ${this.token}`, accept: 'application/json' }, signal: AbortSignal.timeout(this.timeoutMs) })
        if (response.ok) {
          const payload = await response.json()
          if (!payload || !Array.isArray(payload.data) || payload.data.some(row => !row || typeof row !== 'object' || Array.isArray(row))) throw new ProviderError(502, 'invalid_payload')
          state.consecutiveFailures = 0; state.lastSuccess = new Date(this.now()).toISOString()
          return payload
        }
        last = new ProviderError(response.status, response.status === 429 ? 'rate_limited' : 'upstream_http')
        if (response.status !== 429 && response.status < 500) throw last
        if (attempt < 3) {
          const header = response.headers.get('retry-after')
          const seconds = Number(header)
          const retryAfter = header ? (Number.isFinite(seconds) ? seconds * 1000 : Date.parse(header) - this.now()) : 0
          await this.sleep(Math.min(30000, Math.max(retryAfter || 0, 500 * 2 ** attempt + this.random() * 250)))
        }
      } catch (error) {
        if (error instanceof ProviderError && ((error.status < 500 && error.status !== 429) || error.code === 'invalid_payload')) { state.failures++; throw error }
        last = error instanceof ProviderError ? error : new ProviderError(504, 'network_or_timeout')
        if (!(error instanceof ProviderError) && attempt < 3) await this.sleep(500 * 2 ** attempt + this.random() * 250)
      }
    }
    state.failures++; state.consecutiveFailures++
    if (state.consecutiveFailures >= 3) state.openUntil = this.now() + 60000
    throw last
  }
}
