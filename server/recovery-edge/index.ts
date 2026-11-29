import { timingSafeEqual } from 'node:crypto'
const expectedHash = 'a32136148e7c0f29f7f73f1ae5870b47fcfa9a7e8db7af9e2ab7d6fe07eb8f41'
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
Deno.serve(async request => {
  if (request.method !== 'POST') return reply(405, { error: 'Method not allowed' })
  const key = request.headers.get('x-recovery-key') || ''
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key)))
  const expected = Uint8Array.from(expectedHash.match(/../g)!, value => parseInt(value, 16))
  if (!timingSafeEqual(digest, expected)) return reply(401, { error: 'Unauthorized' })
  try {
    const text = await request.text()
    if (text.length > 20 * 1024 * 1024) return reply(413, { error: 'Snapshot exceeds size limit' })
    const body = JSON.parse(text)
    const headers = { apikey: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, authorization: 'Bearer ' + Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, 'content-type': 'application/json' }
    const base = Deno.env.get('SUPABASE_URL')! + '/rest/v1/'
    if (body.action === 'read') {
      const response = await fetch(base + 'override_lab_snapshots?select=revision,payload,checksum&order=revision.desc&limit=1', { headers })
      return reply(response.status, await response.json())
    }
    if (body.action !== 'save' || typeof body.snapshot_payload !== 'string' || !/^[a-f0-9]{64}$/.test(body.snapshot_checksum) || !Number.isSafeInteger(body.expected_revision) || body.expected_revision < 0) return reply(400, { error: 'Invalid snapshot request' })
    const compressed = Uint8Array.from(atob(body.snapshot_payload), char => char.charCodeAt(0))
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', compressed)), value => value.toString(16).padStart(2, '0')).join('')
    if (hash !== body.snapshot_checksum) return reply(400, { error: 'Checksum mismatch' })
    const response = await fetch(base + 'rpc/override_lab_save_snapshot', { method: 'POST', headers, body: JSON.stringify({ expected_revision: body.expected_revision, snapshot_payload: body.snapshot_payload, snapshot_checksum: body.snapshot_checksum }) })
    return reply(response.status, await response.json())
  } catch {
    return reply(500, { error: 'Recovery storage request failed' })
  }
})
