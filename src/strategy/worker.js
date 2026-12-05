import { optimize } from './engine.js'
self.onmessage = async ({ data }) => {
  const started = performance.now()
  try {
    const result = await optimize(data.config, progress => self.postMessage({ id: data.id, progress }))
    self.postMessage({ id: data.id, result, elapsedMs: performance.now() - started })
  } catch (error) { self.postMessage({ id: data.id, error: error.message || 'Simulation failed' }) }
}
