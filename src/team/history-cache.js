// Public season history only. Private scouting must never enter this cache.
const cache = new Map()
const pending = new Map()
const TTL = 5 * 60 * 1000
export const normalizeNumber = value => String(value || '').trim().replace(/^#/, '').replace(/\s+/g, '').toUpperCase()
export const validNumber = value => /^[0-9]{1,5}[A-Z]?$/.test(normalizeNumber(value))

export function cachedTeamNumbers() { return [...cache.keys()].map(key => key.split(':').at(-1)) }

export function requestHistory(number, fetcher, { signal, fresh = false, context = 'active' } = {}) {
  number = normalizeNumber(number)
  if (!validNumber(number)) return Promise.reject(new Error('Use up to five digits and an optional letter.'))
  if (signal?.aborted) return Promise.reject(new DOMException('Cancelled', 'AbortError'))
  const key = `${context}:${number}`
  const hit = cache.get(key)
  if (!fresh && hit && hit.expires > Date.now()) return Promise.resolve(hit.value)
  let job = pending.get(key)
  if (!job) {
    const controller = new AbortController()
    job = { controller, users: 0 }
    job.promise = Promise.resolve().then(() => fetcher(number, controller.signal)).then(value => {
      cache.set(key, { value, expires: Date.now() + TTL })
      if (cache.size > 128) cache.delete(cache.keys().next().value)
      return value
    }).finally(() => { if (pending.get(key) === job) pending.delete(key) })
    pending.set(key, job)
  }
  job.users++
  return new Promise((resolve, reject) => {
    let finished = false
    const finish = (fn, value) => {
      if (finished) return
      finished = true
      signal?.removeEventListener('abort', abort)
      if (--job.users === 0 && pending.get(key) === job) {
        pending.delete(key)
        job.controller.abort()
      }
      fn(value)
    }
    const abort = () => finish(reject, new DOMException('Cancelled', 'AbortError'))
    signal?.addEventListener('abort', abort, { once: true })
    job.promise.then(value => finish(resolve, value), error => finish(reject, error))
  })
}
