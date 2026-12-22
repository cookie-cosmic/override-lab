import React, { useEffect, useRef, useState } from 'react'
import { useLookupHistory } from '../team/data.js'
import { useWorkspace } from '../access/workspace.js'
import { endpoints, useApi, pct, fmt } from '../api.js'
import TeamNumberInput from '../components/TeamNumberInput.jsx'
import { Badge, Btn, Card, Field, Note, Stat } from '../components/ui.jsx'
import { capabilityProfile, PRIORS } from '../strategy/capabilities.js'
import { playbook, evaluatePrediction } from '../strategy/playbook.js'
import { RULES } from '../strategy/rules.js'
import { GOALS, toSvg } from '../field/scoring.js'
import './strategy-lab.css'
import SectionLayout from '../components/SectionLayout.jsx'
import { navigate } from '../router.js'

export default function StrategyLab({ query, sku }) {
  const initial = [...(query?.get('red') || ',').split(','), ...(query?.get('blue') || ',').split(',')].slice(0, 4)
  while (initial.length < 4) initial.push('')
  const [teams, setTeams] = useState(initial)
  const [matchKey, setMatchKey] = useState(query?.get('match') || '')
  const [side, setSide] = useState(query?.get('side') === 'blue' ? 'blue' : 'red')
  const [mode, setMode] = useState('quick'), [risk, setRisk] = useState('balanced'), [level, setLevel] = useState('standard')
  const [seed, setSeed] = useState(424242), [assumptions, setAssumptions] = useState({}), [locks, setLocks] = useState({})
  const [revisions, setRevisions] = useState({})
  const [result, setResult] = useState(null), [progress, setProgress] = useState(null), [error, setError] = useState(null)
  const [elapsed, setElapsed] = useState(null), [message, setMessage] = useState(null), [reference, setReference] = useState(null)
  const [saving, setSaving] = useState(false)
  const [scout, setScout] = useState({ team: initial[0] || '', metric: 'cycleSeconds', value: '', revision: 'current' })
  const { records, loading, errors, load, clearError } = useLookupHistory()
  const observations = useWorkspace('strategy-observations')
  const history = useWorkspace('strategies', sku)
  const { data: event } = useApi(sku ? endpoints.matches(sku) : null)
  const worker = useRef(null), timer = useRef(null), runId = useRef(0), cache = useRef(new Map())
  const profiles = teams.map(team => capabilityProfile(team, { history: records[team], observations: observations.records, revision: revisions[team] || 'current', assumptions: assumptions[team] || {} }))
  const roster = [...new Set((event?.matches || []).flatMap(m => [...m.red, ...m.blue]))]
  const stop = () => { runId.current++; worker.current?.terminate(); worker.current = null; clearTimeout(timer.current); setProgress(null) }
  useEffect(() => { for (const n of initial.filter(Boolean)) load(n); return () => { worker.current?.terminate(); clearTimeout(timer.current) } }, [])
  const invalidate = () => { stop(); setResult(null); setError(null); setMessage(null) }
  const changeTeam = (i, n) => { invalidate(); setReference(null); clearError(teams[i]); setTeams(t => t.map((v, j) => i === j ? n : v)) }
  const setAssumption = (team, metric, value) => {
    if (metric !== 'canToggle' && (!Number.isFinite(value) || (PRIORS[metric].family === 'beta' ? value < 0 || value > 1 : value < 0.5 || value > 120))) { setError('Assumption is outside the supported range.'); return }
    invalidate()
    setAssumptions(a => ({ ...a, [team]: { ...a[team], [metric]: value } }))
  }
  const run = () => {
    stop(); setError(null); setMessage(null)
    if (new Set(teams).size !== 4 || teams.some(t => !/^[0-9]{1,5}[A-Z]?$/.test(t))) { setError('Enter four distinct valid team numbers.'); return }
    if (!Number.isSafeInteger(Number(seed))) { setError('Seed must be a finite integer.'); return }
    const config = { profiles, side, mode, risk, level, seed: Number(seed), locks }
    const key = JSON.stringify(config)
    if (cache.current.has(key)) { setResult(cache.current.get(key)); setMessage('Reused identical configuration and seed.'); return }
    const id = ++runId.current
    setProgress({ stage: 'starting', completed: 0, total: 500 })
    const started = performance.now()
    try {
      const w = new Worker(new URL('../strategy/worker.js', import.meta.url), { type: 'module' })
      worker.current = w
      timer.current = setTimeout(() => { stop(); setError('Computation timed out. Try Quick or a smaller candidate set.'); }, mode === 'deep' ? 600000 : 180000)
      w.onmessage = ({ data }) => {
        if (data.id !== runId.current) return
        if (data.progress) { setProgress(data.progress); return }
        clearTimeout(timer.current); w.terminate(); worker.current = null; setProgress(null)
        if (data.error) { setError(data.error); return }
        setElapsed(Math.round(performance.now() - started)); setResult(data.result)
        setReference(prev => prev || data.result.finalists[0].win)
        cache.current.set(key, data.result)
        if (cache.current.size > 4) cache.current.delete(cache.current.keys().next().value)
      }
      w.onerror = () => { stop(); setError('The simulation worker failed. Retry the run.'); }
      w.postMessage({ id, config })
    } catch (e) { stop(); setError(e.message) }
  }
  const selectMatch = key => {
    invalidate(); setReference(null); setMatchKey(key)
    const m = event?.matches?.find(m => m.key === key)
    if (!m) return
    setTeams([...m.red.slice(0, 2), ...m.blue.slice(0, 2)])
    for (const n of [...m.red, ...m.blue]) load(n)
  }
  const save = async () => {
    setSaving(true); setError(null)
    try {
      // Aggregate summaries only; individual trials/field trace stay in memory.
      const { example, ...aggregate } = result
      await history.add({ matchKey, eventSku: sku, teams, result: aggregate, profiles, assumptions, revisions, playbook: playbook(result) })
      setMessage('Saved privately to your authorized team workspace.')
    } catch (e) { setError(e.message) } finally { setSaving(false) }
  }
  const best = result?.finalists[0]
  return <SectionLayout className="strategy-lab" label="Strategy workspace">
    <Card title="Strategy Lab" subtitle="Monte Carlo strategy research" right={<Badge tone="warn">hypothetical · experimental</Badge>}>
      {sku && <Btn size="sm" onClick={() => navigate(`match-day?event=${encodeURIComponent(sku)}&view=brief${matchKey ? `&m=${encodeURIComponent(matchKey)}` : ''}`)}>Generate Alliance Briefing</Btn>}
      <Note>Compare alliance plans under uncertain capabilities. This research model uses approximate field zones and broad priors where scouting is missing. It has not been calibrated against real matches.</Note>
      <div className="brief-grid">
        <Field label="Tournament match"><select value={matchKey} onChange={e => selectMatch(e.target.value)}><option value="">Hypothetical matchup</option>{(event?.matches || []).map(m => <option key={m.key} value={m.key}>{m.roundLabel} {m.matchnum}{m.scored ? ' · completed' : ' · upcoming'}</option>)}</select></Field>
        <Field label="Optimize for"><select value={side} onChange={e => { invalidate(); setSide(e.target.value) }}><option value="red">Red alliance</option><option value="blue">Blue alliance</option></select></Field>
      </div>
      <div className="brief-grid">{['red', 'blue'].map((alliance, a) => <div className="sim-side" key={alliance}>
        <h3 style={{ color: `var(--${alliance})` }}>{alliance === 'red' ? 'Red' : 'Blue'} alliance</h3>
        {[0, 1].map(slot => { const i = a * 2 + slot; return <TeamNumberInput key={i} label={`${alliance} team ${slot + 1}`} value={teams[i]} onChange={n => changeTeam(i, n)} onCommit={load} loading={loading[teams[i]]} error={errors[teams[i]]} suggestions={roster} /> })}
      </div>)}</div>
      <details><summary>Capabilities and quick scouting</summary><p className="tiny dim">Public alliance scores provide context. Individual cycle times and success rates require observations. Otherwise the model uses its stated priors.</p>
        {profiles.filter(p => p.team).map(p => <div key={p.team} className="strategy-profile">
          <strong>{p.team}</strong> <Badge tone="warn">{p.confidence} confidence</Badge>
          <span className="tiny dim"> Public record: {records[p.team] ? `${records[p.team].matches || 0} matches` : 'not loaded'} · revision {p.revision}</span>
          <div className="table-wrap"><table className="table"><thead><tr><th>Capability</th><th>Central estimate</th><th>Evidence</th><th>Observations</th></tr></thead><tbody>{Object.entries(p.metrics).map(([key, m]) => <tr key={key}><td>{key}</td><td>{m.distribution.family === 'beta' ? pct(m.central) : `${fmt(m.central)} s`}</td><td>{m.source}</td><td>{m.observations}</td></tr>)}</tbody></table></div>
        </div>)}
        <div className="strategy-controls">
          <Field label="Observed robot"><select value={scout.team} onChange={e => setScout(s => ({ ...s, team: e.target.value }))}><option value="">Choose robot</option>{teams.filter(Boolean).map(t => <option key={t}>{t}</option>)}</select></Field>
          <Field label="Metric"><select value={scout.metric} onChange={e => setScout(s => ({ ...s, metric: e.target.value }))}>{Object.keys(PRIORS).map(m => <option key={m}>{m}</option>)}</select></Field>
          <Field label={PRIORS[scout.metric].family === 'beta' ? 'Observed success (0–1)' : 'Observed duration (s)'}><input type="number" value={scout.value} onChange={e => setScout(s => ({ ...s, value: e.target.value }))} /></Field>
          <Btn disabled={!scout.team || scout.value === ''} onClick={async () => {
            const value = Number(scout.value), probability = PRIORS[scout.metric].family === 'beta'
            if (!Number.isFinite(value) || (probability ? value < 0 || value > 1 : value <= 0 || value > 120)) { setError('Observation is outside the supported range.'); return }
            try { await observations.add({ ...scout, revision: revisions[scout.team] || 'current', value, at: new Date().toISOString() }); invalidate(); setScout(s => ({ ...s, value: '' })) } catch (e) { setError(e.message) }
          }}>Save observation</Btn>
        </div>
      </details>
      <details className="tool-details"><summary>Run settings · speed, risk & event type</summary><div className="strategy-controls">
        <Field label="Simulation budget"><select value={mode} onChange={e => { invalidate(); setMode(e.target.value) }}><option value="quick">Quick · 500 / candidate</option><option value="standard">Standard · 5,000 / finalist</option><option value="deep">Deep · 50,000 / finalist</option></select></Field>
        <Field label="Risk preference"><select value={risk} onChange={e => { invalidate(); setRisk(e.target.value) }}>{['conservative', 'balanced', 'aggressive'].map(r => <option key={r}>{r}</option>)}</select></Field>
        <Field label="AWP event criteria"><select value={level} onChange={e => { invalidate(); setLevel(e.target.value) }}><option value="standard">Standard event</option><option value="worldsQualifier">Worlds qualifier</option></select></Field>
      </div>
      </details>
      <details className="tool-details"><summary>Advanced assumptions and What-If</summary>
        <Field label="Reproducible seed"><input type="number" value={seed} onChange={e => { invalidate(); setSeed(e.target.value) }} /></Field>
        {profiles.filter(p => p.team).map(p => <fieldset key={p.team}><legend>{p.team} · {assumptions[p.team] ? 'modified assumptions' : 'estimated defaults'}</legend>
          <Field label="Robot build revision (changing it excludes older observations)"><input value={revisions[p.team] || 'current'} maxLength={80} onChange={e => { invalidate(); setRevisions(r => ({ ...r, [p.team]: e.target.value })) }} /></Field>
          <div className="strategy-controls">{Object.entries(p.metrics).map(([metric, m]) => <Field key={metric} label={metric}><input type="number" step="0.05" min={m.distribution.family === 'beta' ? 0 : 0.5} max={m.distribution.family === 'beta' ? 1 : 120} value={assumptions[p.team]?.[metric] ?? Number(m.central.toFixed(2))} onChange={e => { if (e.target.value !== '') setAssumption(p.team, metric, Number(e.target.value)) }} /></Field>)}</div>
          <label><input type="checkbox" checked={p.canToggle} onChange={e => setAssumption(p.team, 'canToggle', e.target.checked)} /> Can operate toggles</label>
          <Field label="Role lock"><select value={locks[p.team] || ''} onChange={e => { invalidate(); setLocks(l => ({ ...l, [p.team]: e.target.value })) }}><option value="">Optimize role</option>{['stack', 'toggle', 'adaptive'].map(r => <option key={r}>{r}</option>)}</select></Field>
        </fieldset>)}
        <Btn onClick={() => { invalidate(); setAssumptions({}); setLocks({}) }}>Reset to estimated defaults</Btn>
      </details>
      <div className="row" style={{ gap: 8, marginTop: 12 }}><Btn variant="primary" onClick={run} disabled={Boolean(progress) || teams.some(t => loading[t]) || observations.loading}>Generate strategies</Btn>{progress && <Btn onClick={() => { stop(); setMessage('Simulation cancelled.'); }}>Cancel</Btn>}</div>
      {progress && <div role="status" aria-live="polite"><p className="tiny">{progress.stage} · {progress.strategy || 'preparing'} · {progress.completed}/{progress.total}</p><progress value={progress.completed} max={progress.total} /></div>}
      {error && <Note tone="warn">{error}</Note>}{message && <p role="status">{message}</p>}
      {(observations.error || history.error) && <Note tone="warn">Private workspace: {observations.error || history.error}</Note>}
    </Card>
    {result && <>
      <Card title="Compared strategies" subtitle={`${result.confidence} evidence confidence · ${elapsed == null ? '' : `${(elapsed / 1000).toFixed(1)} s computation`} · independent validation seeds`}>
        {result.confidence === 'low' && <Note tone="warn">Insufficient robot-level evidence to establish the best real-world tactic. These results compare stated assumptions; gather scouting observations before treating the ranking as a team recommendation.</Note>}
        <div className="stat-grid"><Stat label="Baseline win" value={pct(result.baseline.win)} /><Stat label="Recommended win" value={pct(best.win)} /><Stat label="Modeled difference" value={`${(result.improvement * 100).toFixed(1)} pp`} /><Stat label="Win / tie / loss" value={`${pct(best.win)} / ${pct(best.tie)} / ${pct(best.loss)}`} /><Stat label="Expected red – blue" value={`${fmt(best.red)} – ${fmt(best.blue)}`} /><Stat label="90% margin interval" value={`${fmt(best.interval[0])} to ${fmt(best.interval[1])}`} /></div>
        <p className="tiny dim">Monte Carlo sampling interval: {pct(best.sampling95[0])}–{pct(best.sampling95[1])}. This measures computational precision. Capability priors and missing physics create additional model uncertainty; prediction accuracy is unknown.</p>
        {reference != null && <p className="tiny">Difference from first What-If run: {((best.win - reference) * 100).toFixed(1)} percentage points.</p>}
        {result.indistinguishable && <Note>Finalists overlap within sampling uncertainty. The evidence does not establish one definitive winner.</Note>}
        <div className="table-wrap"><table className="table"><thead><tr><th>Strategy</th><th>Win</th><th>Margin</th><th>10th percentile</th><th>AWP</th><th>Worst policy win</th><th>Roles</th></tr></thead><tbody>{result.finalists.map(row => <tr key={row.strategy.id}><td>{row.strategy.family}</td><td>{pct(row.win)}</td><td>{fmt(row.meanMargin)}</td><td>{fmt(row.downside)}</td><td>{pct(row.awp)}</td><td>{pct(row.robustness)}</td><td>{row.strategy.assignments.map(a => `${a.team}: ${a.role}`).join('; ')}</td></tr>)}</tbody></table></div>
        <h3>Simulated score-margin distribution</h3><div className="strategy-histogram" role="img" aria-label="Histogram of the recommended strategy's simulated score margins">{best.histogram.map(bin => <div key={bin.low} title={`${bin.low} to ${bin.low + 40}: ${bin.count} trials`} style={{ height: `${Math.max(1, bin.count / Math.max(...best.histogram.map(b => b.count), 1) * 100)}%` }} />)}</div><div className="row" style={{ justifyContent: 'space-between' }}><span>−400</span><span>0 margin</span><span>+400</span></div>
        <details><summary>Model assumptions and versions</summary><p>{result.rulesVersion} · {result.modelVersion} · seed {result.seed}</p>{result.assumptions.map(a => <p key={a} className="small">{a}</p>)}<p><a href={RULES.source} target="_blank" rel="noreferrer">Official manual source</a> · verified {RULES.verifiedAt}. Rules 2.2 take effect December 10, 2026; this model remains pinned to 2.1 pending validation.</p></details>
      </Card>
      <Card title="Sensitivity and practice scenarios" subtitle="Paired simulation estimates · no guaranteed improvement">
        <Note>Each scenario reruns the same strategy and random conditions with one changed capability. Real practice feasibility and model calibration remain unknown. An interval containing zero does not establish a benefit.</Note>
        <div className="table-wrap"><table className="table"><thead><tr><th>Robot</th><th>Capability</th><th>Practice scenario</th><th>Margin change</th><th>Win change</th><th>Sampling interval</th></tr></thead><tbody>{result.sensitivity.map(row => <tr key={`${row.team}:${row.metric}`}><td>{row.team}</td><td>{row.metric}</td><td>{row.description}</td><td>{fmt(row.marginDelta)}</td><td>{(row.winDelta * 100).toFixed(1)} pp</td><td>{(row.pairedSampling95[0] * 100).toFixed(1)} to {(row.pairedSampling95[1] * 100).toFixed(1)} pp</td></tr>)}</tbody></table></div>
      </Card>
      <Card title="Field example" subtitle="One seeded hypothetical trial; colors are not ownership probabilities">
        <svg viewBox="0 0 600 600" className="strategy-field" role="img" aria-label="One simulated field outcome"><rect x="24" y="24" width="552" height="552" fill="var(--bg)" stroke="currentColor" />{GOALS.map(g => { const p = toSvg(g.x, g.y); return <g key={g.id}><circle cx={p.x} cy={p.y} r="24" fill="none" stroke={g.alliance === 'neutral' ? 'currentColor' : `var(--${g.alliance})`} /><text x={p.x} y={p.y + 5} textAnchor="middle" fill="currentColor">{result.example.field.goals[g.id]?.filter(o => o.type === 'pin').length || 0}</text></g> })}{[0, 1, 2, 3].map(q => <text key={q} x={q % 2 ? 440 : 120} y={q < 2 ? 60 : 550} fill={`var(--${result.example.toggles[q] === 'yellow' ? 'text' : result.example.toggles[q]})`}>Q{q + 1}: {result.example.toggles[q]}</text>)}</svg>
      </Card>
      <Card title="Tactical playbook" subtitle="Review assumptions with your alliance before use"><pre className="strategy-playbook">{playbook(result)}</pre><div className="row" style={{ gap: 8 }}><Btn disabled={saving} onClick={save}>{saving ? 'Saving…' : 'Save privately'}</Btn><Btn onClick={async () => { try { await navigator.clipboard.writeText(playbook(result)); setMessage('Playbook copied.'); } catch { setError('Clipboard unavailable. Select and copy the playbook text.'); } }}>Copy briefing</Btn><Btn onClick={() => window.print()}>Print</Btn></div></Card>
    </>}
    <Card title="Saved strategy history" subtitle="Private team predictions · immutable snapshots">
      {!history.records.length && <p className="dim">No saved runs for this event.</p>}
      {history.records.map(saved => { const actual = event?.matches?.find(m => m.key === saved.matchKey); const evaluation = evaluatePrediction(saved, actual?.scored ? actual : null); return <details key={saved.id}><summary>{new Date(saved.createdAt).toLocaleString()} · {saved.teams?.join(' / ')} · {saved.result?.finalists?.[0]?.strategy.family}</summary><pre className="strategy-playbook">{saved.playbook}</pre>{evaluation ? <p>Post-match: score MAE {fmt(evaluation.scoreMae)} · Brier {fmt(evaluation.brier, 3)} · margin error {fmt(evaluation.marginError)} · interval {evaluation.covered ? 'covered actual' : 'missed actual'}. One result does not establish calibration.</p> : <p className="tiny dim">Evaluation requires a server-recorded prediction saved before a known scheduled match had a result.</p>}</details> })}
    </Card>
  </SectionLayout>
}
