import React, { useState } from 'react'
import { api, jdel, jpost, endpoints, useApi, fmt, dateTime } from '../api.js'
import { Card, Stat, Badge, Table, Loading, ErrorBox, Note, Empty, Btn, Field, KV } from '../components/ui.jsx'

import SectionLayout from '../components/SectionLayout.jsx'

export default function DataPage({ sku, navigate }) {
  const { data: eventsData, reload: reloadEvents } = useApi(endpoints.events())
  const { data: summary, reload: reloadSummary } = useApi(sku ? endpoints.summary(sku) : null)
  const { data: rules } = useApi('/api/rules')

  const [ingestSku, setIngestSku] = useState('')
  const [provider, setProvider] = useState('robotevents')
  const [busy, setBusy] = useState(null)
  const [msg, setMsg] = useState(null)

  const [csvSku, setCsvSku] = useState('')
  const [csvName, setCsvName] = useState('')
  const [csv, setCsv] = useState('')

  const events = eventsData?.events || []

  const run = async (label, fn) => {
    setBusy(label)
    setMsg(null)
    try {
      const out = await fn()
      setMsg({ tone: 'good', text: typeof out === 'string' ? out : JSON.stringify(out) })
      return out
    } catch (e) {
      setMsg({ tone: 'bad', text: e.message })
      return null
    } finally {
      setBusy(null)
    }
  }

  const doIngest = async () => {
    const out = await run('ingest', () => jpost('/api/ingest', { sku: ingestSku.trim(), provider }))
    if (out) {
      reloadEvents()
      navigate(`overview/${out.sku}`)
    }
  }

  const doCsv = async () => {
    const out = await run('csv', () => jpost('/api/ingest/csv', { sku: csvSku.trim(), name: csvName || csvSku.trim(), csv }))
    if (out) {
      reloadEvents()
      navigate(`overview/${out.sku}`)
    }
  }

  const doDelete = async (target) => {
    if (!confirm(`Delete ${target} and everything derived from it?`)) return
    const out = await run('delete', () => jdel(`/api/events/${encodeURIComponent(target)}`))
    if (out) {
      reloadEvents()
      navigate('overview')
    }
  }

  return (
    <SectionLayout label="Archive administration" className="data-workspace">
      <div className="grid g4" style={{ marginBottom: 16 }}>
        <Stat label="Events in archive" value={events.length} />
        <Stat label="Tagged timelines" value={summary?.quality?.tagged ?? 0} sub="matches with score events" />
        <Stat label="Counter rules" value={rules?.rules?.length ?? '—'} sub={`version ${rules?.version ?? '—'}`} />
      </div>

      {msg && (
        <div style={{ marginBottom: 14 }}>
          <Note tone={msg.tone}>{msg.text}</Note>
        </div>
      )}

      <div className="apex-import-grid">
        <Card title="Ingest an event" subtitle="post-tournament: pull once, archive locally, never re-hit the rate limit">
          <div className="grid g2">
            <Field label="Event SKU" hint="current-season event, e.g. RE-VRC-26-1234">
              <input className="input mono" value={ingestSku} onChange={(e) => setIngestSku(e.target.value)} placeholder="RE-VRC-…" />
            </Field>
            <Field label="Source" hint="only the live season is ingestable">
              <select value={provider} onChange={(e) => setProvider(e.target.value)}>
                <option value="robotevents">RobotEvents v2 (current season)</option>
              </select>
            </Field>
          </div>
          <div className="row">
            <Btn variant="primary" onClick={doIngest} disabled={!ingestSku.trim() || busy === 'ingest'}>
              {busy === 'ingest' ? 'Ingesting…' : 'Ingest'}
            </Btn>
            <span className="tiny dim">
              RobotEvents returns autonomous / driver / penalty splits when the event has them — that unlocks
              phase attribution, which the public archive cannot provide.
            </span>
          </div>
        </Card>

        <Card title="Import Tournament Manager CSV" subtitle="File → Export → Match List">
          <div className="grid g2">
            <Field label="SKU">
              <input className="input mono" value={csvSku} onChange={(e) => setCsvSku(e.target.value)} placeholder="RE-VRC-…" />
            </Field>
            <Field label="Event name">
              <input className="input" value={csvName} onChange={(e) => setCsvName(e.target.value)} placeholder="optional" />
            </Field>
          </div>
          <Field label="CSV" hint="Paste the Match List export. Field assignments and scheduled times are preserved from the official export.">
            <textarea value={csv} onChange={(e) => setCsv(e.target.value)} placeholder="Match,Field,Red1,Red2,Blue1,Blue2,Red Score,Blue Score,Scheduled" />
          </Field>
          <Btn onClick={doCsv} disabled={!csvSku.trim() || !csv || busy === 'csv'}>
            {busy === 'csv' ? 'Importing…' : 'Import CSV'}
          </Btn>
        </Card>
      </div>

      <Card title="Archive" subtitle="events stored in the local SQLite archive">
        {!events.length ? (
          <Empty>No events yet.</Empty>
        ) : (
          <Table head={['Event', 'Season', { label: 'Teams', cls: 'num' }, { label: 'Matches', cls: 'num' }, { label: '', cls: 'num' }]} wrap={false}>
            {events.map((e) => (
              <tr key={e.sku}>
                <td>
                  <a href={`#/overview/${e.sku}`} onClick={(ev) => { ev.preventDefault(); navigate(`overview/${e.sku}`) }}>
                    {e.name}
                  </a>
                  <div className="tiny dim mono">{e.sku}</div>
                </td>
                <td className="small dim">{e.season || '—'}</td>
                <td className="num">{e.team_count}</td>
                <td className="num">{e.match_count}</td>
                <td className="num">
                  <Btn size="sm" variant="ghost" onClick={() => doDelete(e.sku)}>
                    delete
                  </Btn>
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Card>

      <Card title="Provenance and limits" subtitle="what this build can and cannot know">
        <div className="grid g2">
          <div>
            <KV
              items={[
                { k: 'Archive', v: 'data/vex.db (SQLite)' },
                { k: 'Scope', v: 'current season only' },
                { k: 'Counter rules', v: 'data/counter-rules.json' },
                { k: 'RobotEvents token', v: 'ROBOTEVENTS_TOKEN in server .env' }
              ]}
            />
          </div>
          <div>
            <KV
              items={[
                { k: 'Ratings', v: 'OPR (ridge LS) + Elo bootstrap' },
                { k: 'Win prob', v: 'Normal margin model' },
                { k: 'Attribution', v: 'Shapley over OPR value' },
                { k: 'Timelines', v: 'tagged or absent — never invented' }
              ]}
            />
          </div>
        </div>
        <div style={{ marginTop: 12 }}>
          <Note tone="warn">
            Public archives carry final scores only. Anything that requires a point-by-point timeline — in-game win probability, WPA,
            cycle times — is marked unavailable rather than estimated, unless a supported source supplies
            the breakdown. That gap is the honest boundary of this tool.
          </Note>
        </div>
      </Card>
    </SectionLayout>
  )
}
