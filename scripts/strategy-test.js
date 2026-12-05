import test from 'node:test'
import assert from 'node:assert/strict'
import { capabilityProfile } from '../src/strategy/capabilities.js'
import { random } from '../src/strategy/random.js'
import { RULES, evaluate, awpFor } from '../src/strategy/rules.js'
import { initializeField, simulateTrial, generateCandidates, optimize, summarize, toggleValue } from '../src/strategy/engine.js'
import { emptyScenario } from '../src/field/scoring.js'
import { requestHistory, normalizeNumber, validNumber } from '../src/team/history-cache.js'
import { evaluatePrediction } from '../src/strategy/playbook.js'
import { strategyLink } from '../src/strategy/links.js'

// All robots and observations in this file are synthetic fixtures.
const profiles = ['1A', '2B', '3C', '4D'].map(t => capabilityProfile(t))
const strategy = generateCandidates(profiles, 'red')[0]
const pin = (top, bottom = 'yellow') => ({ type: 'pin', top, bottom })
const cup = clearUp => ({ type: 'cup', clearUp })

test('seeded RNG and beta sampling are reproducible and bounded', () => {
  const a = random(123), b = random(123)
  for (let i = 0; i < 1000; i++) { const x = a.beta(2, 3); assert.equal(x, b.beta(2, 3)); assert.ok(x > 0 && x < 1) }
})
test('beta prior has expected sampling mean', () => {
  const rng = random(123)
  const mean = Array.from({ length: 20000 }, () => rng.beta(2, 3)).reduce((a, b) => a + b) / 20000
  assert.ok(Math.abs(mean - 0.4) < 0.015)
})
test('alliance scores never invent individual capabilities', () => {
  const a = capabilityProfile('1A'), b = capabilityProfile('1A', { history: { avgScore: 500, matches: 30 } })
  assert.deepEqual(a.metrics, b.metrics)
  assert.equal(b.confidence, 'low')
})
test('observations are scoped to robot revision and future data excluded', () => {
  const options = { now: '2026-12-05T00:00:00Z', observations: [
    { team: '1A', revision: 'old', metric: 'cycleSeconds', value: 1, at: '2026-12-04' },
    { team: '1A', revision: 'current', metric: 'cycleSeconds', value: 2, at: '2026-12-06' }
  ] }
  assert.deepEqual(capabilityProfile('1A', options).metrics, capabilityProfile('1A').metrics)
})
test('shared inventory contains the official object totals and unique ids', () => {
  const s = initializeField(profiles)
  assert.equal(s.objects.filter(o => o.type === 'pin').length, RULES.pins)
  assert.equal(s.objects.filter(o => o.type === 'cup').length, RULES.cups)
  assert.equal(new Set(s.objects.map(o => o.id)).size, 119)
  assert.equal(s.objects.filter(o => o.placed).length, 5)
})
test('visible halves, yellow ownership, midfield and auto scoring fixtures', () => {
  const s = emptyScenario()
  s.goals[0] = [pin('red'), cup(true), pin('red')]
  assert.equal(evaluate(s).red, 5)
  s.toggles[3] = 'blue'
  assert.equal(evaluate(s).blue, 10)
  s.goals[8] = [pin('yellow')]
  s.robots = { red: 1, blue: 0 }
  assert.equal(evaluate(s).red, 23)
  assert.equal(evaluate(s, { autonomous: true }).red, 5)
  const final = evaluate(s, { auto: { red: 10, blue: 0 } })
  assert.equal(final.red, 35)
  s.violations = { red: true, blue: true }
  assert.deepEqual(evaluate(s, { auto: { red: 10, blue: 0 } }).bonus, { red: 0, blue: 0 })
})
test('AWP counts halves, with separate standard and qualifier requirements', () => {
  const s = emptyScenario()
  for (const g of [0, 1]) s.goals[g] = [pin('red'), cup(false), pin('red'), cup(false), pin('red')]
  assert.equal(awpFor(s, 'red').earned, true)
  assert.equal(awpFor(s, 'red', 'worldsQualifier').earned, false)
  s.violations = { red: true }
  assert.equal(awpFor(s, 'red').earned, false)
})
test('toggle value reflects ownership swing, not constant value', () => {
  const s = emptyScenario(); s.goals[0] = [pin('yellow')]
  assert.equal(toggleValue(s, 3, 'red').marginGain, 10)
  s.toggles[3] = 'blue'
  assert.equal(toggleValue(s, 3, 'red').marginGain, 20)
  assert.equal(toggleValue(s, 0, 'red').marginGain, 0)
})
test('trial seed reproducibility, conservation, chronology and nonoverlap', () => {
  for (let seed = 0; seed < 80; seed++) {
    const config = { profiles, strategy, seed, trace: true }
    const a = simulateTrial(config)
    assert.deepEqual(a, simulateTrial(config))
    const placed = Object.values(a.field.goals).flat()
    assert.equal(new Set(placed.map(o => o.id)).size, placed.length)
    assert.ok(placed.filter(o => o.type === 'pin').length <= 63)
    assert.ok(placed.filter(o => o.type === 'cup').length <= 56)
    const times = new Map()
    for (const e of a.field.trace) {
      assert.ok(e.at <= 120)
      if (e.kind !== 'wait') { assert.ok(e.start >= (times.get(e.team) || 0)); assert.ok(e.at > e.start) }
      times.set(e.team, e.at)
      if (e.goal === 8) assert.ok(e.at < 110)
    }
    for (const stack of Object.values(a.field.goals)) stack.forEach((o, i) => assert.equal(o.type, i % 2 ? 'cup' : 'pin'))
  }
})
test('role feasibility respects explicit limitations and locks', () => {
  const limited = profiles.map(p => ({ ...p, canToggle: false }))
  assert.equal(generateCandidates(limited, 'red', { '1A': 'toggle' }).length, 0)
  assert.throws(() => simulateTrial({ profiles: [profiles[0], profiles[0]], strategy }), /distinct/)
})
test('probability normalization and robust summaries', () => {
  const s = summarize([{ red: 1, blue: 0, margin: 1, awp: true, risks: { failures: 0 } }, { red: 0, blue: 0, margin: 0, awp: false, risks: { failures: 0 } }])
  assert.equal(s.win + s.tie + s.loss, 1)
})
test('complete optimizer uses independent validation and repeats deterministically', async () => {
  const start = performance.now()
  const a = await optimize({ profiles, seed: 23 }), b = await optimize({ profiles, seed: 23 })
  assert.deepEqual(a, b)
  assert.equal(a.validationSeedNamespace, 'independent-validation')
  assert.equal(a.finalists[0].trials, 500)
  assert.equal(Object.keys(a.finalists[0].policies).length, 3)
  console.log(`Synthetic Quick optimizer: ${Math.round((performance.now() - start) / 2)} ms per run`)
})
test('team normalization permits numeric-only identifiers', () => {
  assert.equal(normalizeNumber(' #75019d '), '75019D')
  assert.equal(validNumber('1234'), true)
  assert.equal(validNumber('75019DD'), false)
})
test('history requests deduplicate, cache, and cancel obsolete consumers', async () => {
  let calls = 0
  const fetcher = async () => { calls++; await new Promise(resolve => setTimeout(resolve, 15)); return { team: '999A' } }
  const controller = new AbortController()
  const first = requestHistory('999A', fetcher, { signal: controller.signal })
  const second = requestHistory('999A', fetcher)
  controller.abort()
  await assert.rejects(first, { name: 'AbortError' })
  assert.deepEqual(await second, { team: '999A' })
  await requestHistory('999A', fetcher)
  assert.equal(calls, 1)
})
test('failed lookups are retryable', async () => {
  await assert.rejects(requestHistory('999B', async () => { throw new Error('Offline') }), /Offline/)
  assert.deepEqual(await requestHistory('999B', async () => ({ ok: true })), { ok: true })
})
test('post-match metrics exclude predictions recorded after results', () => {
  const row = { win: 0.8, loss: 0.1, tie: 0.1, red: 100, blue: 80, meanMargin: 20, interval: [0, 40] }
  const p = { predictionRecordedBeforeResult: false, result: { side: 'red', finalists: [row] } }
  assert.equal(evaluatePrediction(p, { redScore: 100, blueScore: 80 }), null)
  p.predictionRecordedBeforeResult = true
  assert.equal(evaluatePrediction(p, { redScore: 100, blueScore: 80 }).scoreMae, 0)
})
test('match context transfers through an encoded strategy link', () => {
  const link = strategyLink({ sku: 'VE-TEST', side: 'blue', match: { key: 'event::1', red: ['1A', '2B'], blue: ['3C', '4D'] } })
  const q = new URLSearchParams(link.split('?')[1])
  assert.equal(q.get('red'), '1A,2B'); assert.equal(q.get('side'), 'blue'); assert.equal(q.get('match'), 'event::1')
})
