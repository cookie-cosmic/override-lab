import React, { useEffect, useMemo, useState } from 'react'
import { useAccess } from '../access/AccessContext.jsx'
import { api, jdel, jpost, jput, useApi } from '../api.js'
import { Badge, Btn, Card, Empty, Field, Note, Stat, Table } from '../components/ui.jsx'
import Icon from '../components/Icons.jsx'
import { navigate } from '../router.js'

// The server normalises a code exactly as a login does. Mirroring that here means the owner is
// typing, and seeing, the code that will actually be issued.
const sanitiseCode = (v) => String(v).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 32)

/**
 * Review of any team's private workspace, without that team's PIN. It is a page of the same
 * shape as the team's own tools — counts, features, then one table per collection — rather than
 * a bare list of ids, and it is read-only on purpose.
 */
const recordTitle = (r) => r.title || r.label || r.name || r.question || r.kind || r.id
const recordDetail = (r) => {
  if (Array.isArray(r.items)) return `${r.items.filter((i) => i && (i.done || i.checked)).length}/${r.items.length} done`
  if (Array.isArray(r.entries)) return `${r.entries.length} entries`
  if (r.matches != null) return `${r.matches} matches`
  return r.status || r.priority || r.result || r.outcome || r.note || '—'
}

import {SectionRail} from '../components/SectionLayout.jsx'

export function OwnerViewTeam({ team }) {
  const { isOwner } = useAccess()
  const { data, error, loading, reload } = useApi(isOwner && team ? `/api/workspace/all?team=${encodeURIComponent(team)}` : null)
  const access = useApi(isOwner && team ? `/api/access/teams/${encodeURIComponent(team)}` : null)
  if (!isOwner) return <Note tone="bad">Owner authorization required.</Note>
  if (!team) return <Empty>Open a team from the owner console to review it.</Empty>
  if (loading) return <div className="skeleton-block" aria-busy="true">Loading {team}&apos;s workspace…</div>
  if (error) return <Note tone="bad">{error}</Note>

  const collections = data?.collections || {}
  const names = Object.keys(collections)
  const total = names.reduce((n, key) => n + (collections[key]?.length || 0), 0)
  const catalog = access.data?.catalog || {}
  const features = access.data?.team?.features || []
  const status = access.data?.team?.status || 'unknown'
  const sessions = access.data?.sessions || []
  const emptyNames = names.filter((name) => !(collections[name] || []).length)

  return (
    <div>
      <header className="page-head">
        <div>
          <div className="eyebrow">Team review</div>
          <h2 className="mono">{team}</h2>
          <p className="small dim">Read-only. Everything this team has saved, without its PIN; opening it is written to the security log.</p>
        </div>
        <div className="row" style={{ gap: 6 }}>
          <Badge tone={['approved', 'issued'].includes(status) ? 'good' : 'warn'}>{status}</Badge>
          <Badge tone="warn">read-only</Badge>
          <Btn size="sm" variant="ghost" onClick={reload}>Refresh</Btn>
        </div>
      </header>

      <div className="grid g4" style={{ marginBottom: 14 }}>
        <Stat label="Features enabled" value={features.length} sub={`of ${Object.keys(catalog).length || features.length}`} />
        <Stat label="Saved records" value={total} sub={`${names.length} collections`} />
        <Stat label="Device sessions" value={sessions.length} sub="issued to this team" />
        <Stat label="PIN" value={access.data?.team?.hasPin ? 'issued' : 'none'} sub={`workspace ${status}`} />
      </div>

      <Note>
        This is an owner view of the team&apos;s own records. It is not a silent impersonation: nothing is edited from here, and
        the team&apos;s workspace is unchanged.
      </Note>

      <Card title="Features" subtitle="what the server lets this team use" right={<Btn size="sm" variant="ghost" onClick={() => navigate('owner')}>Back to owner console</Btn>}>
        {features.length ? (
          <div className="row wrap" style={{ gap: 5 }}>
            {features.map((f) => (
              <span className="chip" key={f}>{catalog[f] || f}</span>
            ))}
          </div>
        ) : (
          <p className="small dim">No features enabled. Use Features in the owner console to grant tools.</p>
        )}
      </Card>

      {names
        .filter((name) => (collections[name] || []).length)
        .map((name) => {
        const rows = collections[name] || []
        return (
          <Card key={name} title={name} subtitle={`${rows.length} record${rows.length === 1 ? '' : 's'}`} flush>
            {rows.length ? (
              <Table head={['Record', 'Detail', 'Updated']}>
                {rows.slice(0, 25).map((r) => (
                  <tr key={r.id}>
                    <td className="small">{recordTitle(r)}</td>
                    <td className="tiny dim">{recordDetail(r)}</td>
                    <td className="tiny dim">{r.updatedAt ? new Date(r.updatedAt).toLocaleString() : '—'}</td>
                  </tr>
                ))}
              </Table>
            ) : (
              <Empty>Nothing saved in {name} yet.</Empty>
            )}
          </Card>
        )
      })}

      {emptyNames.length > 0 && (
        <Card title="Nothing saved yet" subtitle="collections this team has not used">
          <div className="row wrap" style={{ gap: 5 }}>
            {emptyNames.map((name) => (
              <span className="chip dim" key={name}>{name}</span>
            ))}
          </div>
        </Card>
      )}

      {!names.length && <Empty>This team has not saved anything yet.</Empty>}
    </div>
  )
}

const TABS = [
  { id: 'chapters', label: 'Chapters' },
  { id: 'teams', label: 'Teams' },
  { id: 'requests', label: 'Requests' },
  { id: 'sessions', label: 'Sessions' },
  { id: 'audit', label: 'Audit' },
  { id: 'season', label: 'Season' }
]

const PRESETS = [
  ['stats', 'Statistics only'],
  ['standard', 'Standard team access'],
  ['full', 'Full competitive intelligence']
]

function SecretReveal({ value, label, notice }) {
  const [shown, setShown] = useState(true)
  const [copied, setCopied] = useState(false)
  return (
    <div className="secret-box">
      <div className="row">
        <strong>{label}</strong>
        <Badge tone="warn">shown once</Badge>
      </div>
      <div className="secret-value mono" aria-live="polite">{shown ? value : '••••-••••-••••'}</div>
      <div className="row" style={{ gap: 6 }}>
        <Btn size="sm" variant="ghost" onClick={() => setShown((v) => !v)}>{shown ? 'Hide' : 'Show'}</Btn>
        <Btn
          size="sm"
          variant="ghost"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(value)
              setCopied(true)
              setTimeout(() => setCopied(false), 1500)
            } catch {
              /* clipboard may be blocked; the value is visible above */
            }
          }}
        >
          {copied ? 'Copied' : 'Copy'}
        </Btn>
        <span className="tiny dim">{notice}</span>
      </div>
    </div>
  )
}

export default function Owner() {
  const { isOwner, access, logout } = useAccess()
  const [tab, setTab] = useState('chapters')
  const [reviewLegacy, setReviewLegacy] = useState(false)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const [reveal, setReveal] = useState(null)
  const [totp, setTotp] = useState('')

  const chapters = useApi(isOwner ? '/api/access/chapters' : null)
  const teams = useApi(isOwner ? '/api/access/teams' : null)
  const requests = useApi(isOwner ? '/api/access/requests' : null)
  const sessions = useApi(isOwner ? '/api/access/sessions' : null)
  const audit = useApi(isOwner ? '/api/access/audit?limit=200' : null)
  const season = useApi(isOwner ? '/api/access/season' : null)
  const system = useApi(isOwner ? '/api/system/health' : null)
  const legacyScouting = useApi(isOwner && reviewLegacy ? '/api/system/legacy-scouting' : null)
  const rulesSources = useApi(isOwner ? '/api/system/rules' : null)

  const [chapterName, setChapterName] = useState('')
  const [chapterSeason, setChapterSeason] = useState('')
  const [chapterExpiry, setChapterExpiry] = useState('')
  const [chapterCode, setChapterCode] = useState('')
  // Credentials the owner types instead of accepting a generated one, keyed by chapter or team.
  const [codeDraft, setCodeDraft] = useState({})
  const [adminDraft, setAdminDraft] = useState({})
  const [pinDraft, setPinDraft] = useState({})
  const [newTeam, setNewTeam] = useState({ chapter: '', team: '' })
  const [enable, setEnable] = useState({ team: '', chapter: '', preset: 'standard' })
  // Declared before the owner check: a hook after a conditional return breaks React's hook
  // ordering as soon as the session changes (for example, signing out on this page).
  const [featureDraft, setFeatureDraft] = useState({ team: null, features: [] })

  const reloadAll = () => {
    chapters.reload()
    teams.reload()
    requests.reload()
    sessions.reload()
    audit.reload()
    season.reload()
  }

  if (!isOwner) {
    return (
      <Card title="Restricted">
        <p className="small">This area is not available for this session.</p>
        <Btn size="sm" variant="ghost" onClick={() => navigate('home')}>Back to the homepage</Btn>
      </Card>
    )
  }

  const run = async (fn, label) => {
    setBusy(true)
    setError(null)
    try {
      const out = await fn()
      reloadAll()
      return out
    } catch (e) {
      setError(`${label}: ${e.message}`)
      return null
    } finally {
      setBusy(false)
    }
  }

  const createChapter = async (e) => {
    e.preventDefault()
    const out = await run(
      () =>
        jpost('/api/access/chapters', {
          name: chapterName,
          season: chapterSeason,
          expiresAt: chapterExpiry || null,
          code: chapterCode || null
        }),
      'Could not create chapter'
    )
    if (!out) return
    setChapterName('')
    setChapterCode('')
    if (out?.code) {
      setReveal({
        label: `Access code for ${out.chapter?.name || 'the new chapter'}`,
        value: out.code,
        notice: 'Give this to the chapter coordinator through a private channel.'
      })
    }
  }

  const issueCode = async (id, chosen, name) => {
    const out = await run(() => jpost(`/api/access/chapters/${id}/code`, { code: chosen || null }), 'Could not issue code')
    if (!out) return
    setCodeDraft((drafts) => ({ ...drafts, [id]: '' }))
    setReveal({ label: `Access code for ${name || 'chapter'}`, value: out.code, notice: 'Give this to the chapter coordinator through a private channel.' })
  }

  const issueAdminPassword = async (id, chosen, name) => {
    const out = await run(
      () => jpost(`/api/access/chapters/${id}/admin-code`, { code: chosen || null }),
      'Could not issue administrator password'
    )
    if (!out) return
    setAdminDraft((drafts) => ({ ...drafts, [id]: '' }))
    setReveal({
      label: `Administrator password for ${name || 'chapter'}`,
      value: out.password,
      notice: 'Shown once. It elevates a chapter device; it is not a team code.'
    })
  }

  const deleteChapter = async (id, name) => {
    if (!totp) {
      setError('Enter a current authenticator code in the field at the top of this page before deleting a chapter.')
      return
    }
    if (!window.confirm(`Delete ${name}? Its teams will be suspended and their sessions revoked. Private records are kept.`)) return
    await run(() => api(`/api/access/chapters/${id}`, { method: 'DELETE', headers: { 'x-ol-totp': totp } }), 'Could not delete chapter')
  }

  const saveFeatures = async (features) => {
    const out = await run(() => jput(`/api/access/teams/${featureDraft.team}`, { features }), 'Could not save features')
    // Show exactly what the server stored, which is also the confirmation that it saved.
    if (out?.team) setFeatureDraft({ team: out.team.team, features: out.team.features })
  }

  const applyPreset = async (preset) => {
    const out = await run(() => jput(`/api/access/teams/${featureDraft.team}`, { preset }), 'Could not apply preset')
    if (out?.team) setFeatureDraft({ team: out.team.team, features: out.team.features })
  }

  const issuePin = async (team, chosen) => {
    const out = await run(() => jpost(`/api/access/teams/${team}/pin`, { pin: chosen || null }), 'Could not issue PIN')
    if (!out) return
    setPinDraft((drafts) => ({ ...drafts, [team]: '' }))
    setReveal({ label: `Team PIN for ${team}`, value: out.pin, notice: 'Shown once and stored only as a hash. Give it to the captain privately.' })
  }

  const chapterList = chapters.data?.chapters || []
  const teamList = teams.data?.teams || []
  const catalog = teams.data?.catalog || {}
  const requestList = requests.data?.requests || []
  const sessionList = sessions.data?.sessions || []
  const auditList = audit.data?.entries || []
  const activeRequest = { chapters, teams, requests, sessions, audit, season }[tab]

  return (
    <div className="owner-console">
      <header className="page-head">
        <div>
          <div className="eyebrow">Platform owner</div>
          <h2>Access & audit</h2>
          <p className="small dim">Unrestricted administrative authority. Every action here is audited.</p>
        </div>
        <div className="row" style={{ gap: 6 }}>
          <Badge tone="good">owner session</Badge>
          <Btn size="sm" variant="ghost" onClick={() => { logout(); navigate('home') }}>Sign out</Btn>
        </div>
      </header>

      {error && <Note tone="bad" role="alert">{error}</Note>}
      {activeRequest.error && (
        <Note tone="bad" role="alert">
          {activeRequest.error}{' '}
          <Btn size="sm" variant="ghost" onClick={activeRequest.reload}>Try again</Btn>
        </Note>
      )}
      {activeRequest.loading && <p role="status">Loading {tab}…</p>}

      {reveal && (
        <SecretReveal
          value={reveal.value}
          label={reveal.label}
          notice={reveal.notice}
        />
      )}
      {reveal && (
        <div className="row" style={{ marginBottom: 10 }}>
          <Btn size="sm" variant="ghost" onClick={() => setReveal(null)}>Dismiss</Btn>
        </div>
      )}

      <details className="sensitive-confirmation"><summary>Confirm a sensitive administrative action</summary><Card title="Sensitive confirmations" subtitle="destructive actions need a fresh authenticator code">
        <Field label="Current authenticator code" hint="Required for deleting a chapter or rotating a platform-wide setting.">
          <input
            value={totp}
            onChange={(e) => setTotp(e.target.value.replace(/\D/g, '').slice(0, 6))}
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="123456"
            style={{ maxWidth: 160 }}
          />
        </Field>
      </Card>

      </details>
      <div className="admin-workspace"><SectionRail items={TABS} value={tab} onChange={setTab} label="Owner sections"/><div className="admin-content">

      {tab === 'chapters' && (
        <>
          <Card title="Create a chapter">
            <form onSubmit={createChapter} className="form-grid">
              <Field label="Chapter name">
                <input value={chapterName} onChange={(e) => setChapterName(e.target.value)} placeholder="Coppell Robotics" required />
              </Field>
              <Field label="Access code" hint="Optional. Type the code this chapter should use, or leave it blank and issue one later.">
                <input
                  value={chapterCode}
                  onChange={(e) => setChapterCode(sanitiseCode(e.target.value))}
                  placeholder="COPPELL26"
                  autoComplete="off"
                  spellCheck={false}
                />
              </Field>
              <Field label="Season">
                <input value={chapterSeason} onChange={(e) => setChapterSeason(e.target.value)} />
              </Field>
              <Field label="Access expires" hint="Leave blank to follow the configured season end.">
                <input type="date" value={chapterExpiry} onChange={(e) => setChapterExpiry(e.target.value)} />
              </Field>
              <div className="row" style={{ alignItems: 'flex-end' }}>
                <Btn type="submit" variant="primary" disabled={busy || chapterName.trim().length < 2}>Create chapter</Btn>
              </div>
            </form>
          </Card>

          {chapterList.map((c) => (
            <Card key={c.id} title={c.name} subtitle={`${c.teams.length} team${c.teams.length === 1 ? '' : 's'} · ${c.status}`} right={<Badge tone={c.hasCode ? 'good' : 'warn'}>{c.hasCode ? 'code issued' : 'no code'}</Badge>}>
              <div className="form-grid" style={{ marginBottom: 10 }}>
                <Field
                  label={c.hasCode ? 'Change the access code' : 'Set the access code'}
                  hint="Issued exactly as typed. Leave it blank to have one generated."
                >
                  <div className="row" style={{ gap: 6 }}>
                    <input
                      value={codeDraft[c.id] || ''}
                      onChange={(e) => setCodeDraft({ ...codeDraft, [c.id]: sanitiseCode(e.target.value) })}
                      placeholder={c.codeHint ? `current ends ${c.codeHint}` : 'COPPELL26'}
                      aria-label={`Access code for ${c.name}`}
                      autoComplete="off"
                      spellCheck={false}
                    />
                    <Btn size="sm" onClick={() => issueCode(c.id, codeDraft[c.id], c.name)} disabled={busy}>
                      {c.hasCode ? 'Set code' : 'Issue code'}
                    </Btn>
                  </div>
                </Field>
                <Field
                  label={c.hasAdminPassword ? 'Change the admin password' : 'Set the admin password'}
                  hint="Elevates a chapter device. It is not a team code."
                >
                  <div className="row" style={{ gap: 6 }}>
                    <input
                      value={adminDraft[c.id] || ''}
                      onChange={(e) => setAdminDraft({ ...adminDraft, [c.id]: sanitiseCode(e.target.value) })}
                      placeholder="blank to generate"
                      aria-label={`Administrator password for ${c.name}`}
                      autoComplete="off"
                      spellCheck={false}
                    />
                    <Btn size="sm" variant="ghost" onClick={() => issueAdminPassword(c.id, adminDraft[c.id], c.name)} disabled={busy}>
                      {c.hasAdminPassword ? 'Set password' : 'Issue password'}
                    </Btn>
                  </div>
                </Field>
              </div>
              <div className="row wrap" style={{ gap: 8, justifyContent: 'space-between', alignItems: 'center' }}>
                <span className="tiny dim">
                  {c.hasCode ? `access code issued${c.codeHint ? ` (ends ${c.codeHint})` : ''} · ` : 'no access code yet · '}
                  {c.expiresAt ? `expires ${new Date(c.expiresAt).toLocaleDateString()}` : 'expiry follows the season'}
                </span>
                <Btn size="sm" variant="ghost" onClick={() => deleteChapter(c.id, c.name)} disabled={busy}>Delete chapter</Btn>
              </div>

              <div className="row wrap" style={{ gap: 6, marginBottom: 8 }}>
                {c.teams.map((t) => (
                  <span className="chip" key={t}>
                    <span className="mono">{t}</span>
                    <button
                      type="button"
                      className="chip-x"
                      aria-label={`Remove ${t} from ${c.name}`}
                      onClick={() => run(() => jdel(`/api/access/chapters/${c.id}/teams/${t}`), 'Could not remove team')}
                    >
                      ×
                    </button>
                  </span>
                ))}
                {!c.teams.length && <span className="tiny dim">No teams assigned.</span>}
              </div>

              <form
                className="row"
                style={{ gap: 6 }}
                onSubmit={async (e) => {
                  e.preventDefault()
                  if (!newTeam.chapter) setNewTeam({ chapter: c.id, team: newTeam.team })
                  await run(() => jpost(`/api/access/chapters/${c.id}/teams`, { team: newTeam.team }), 'Could not add team')
                  setNewTeam({ chapter: c.id, team: '' })
                }}
              >
                <input
                  value={newTeam.chapter === c.id || !newTeam.chapter ? newTeam.team : ''}
                  onChange={(e) => setNewTeam({ chapter: c.id, team: e.target.value.toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 6) })}
                  placeholder="75019D"
                  aria-label={`Add a team to ${c.name}`}
                  style={{ maxWidth: 140 }}
                />
                <Btn type="submit" size="sm" disabled={busy || !newTeam.team}>Assign team</Btn>
              </form>
            </Card>
          ))}
          {!chapters.loading && !chapters.error && !chapterList.length && <Empty>No chapters yet. Create one to issue the first access code.</Empty>}
        </>
      )}

      {tab === 'teams' && (
        <>
          <Card title="Enable a workspace" subtitle="a team is invisible to its own members until you enable it and issue a PIN">
            <form
              className="form-grid"
              onSubmit={async (e) => {
                e.preventDefault()
                await run(
                  () => jpost(`/api/access/teams/${enable.team}/enable`, { chapterId: enable.chapter || null, preset: enable.preset }),
                  'Could not enable team'
                )
                setEnable({ team: '', chapter: enable.chapter, preset: enable.preset })
              }}
            >
              <Field label="Team number">
                <input value={enable.team} onChange={(e) => setEnable({ ...enable, team: e.target.value.toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 6) })} placeholder="75019D" />
              </Field>
              <Field label="Chapter">
                <select value={enable.chapter} onChange={(e) => setEnable({ ...enable, chapter: e.target.value })}>
                  <option value="">none</option>
                  {chapterList.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </Field>
              <Field label="Preset">
                <select value={enable.preset} onChange={(e) => setEnable({ ...enable, preset: e.target.value })}>
                  {PRESETS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                </select>
              </Field>
              <div className="row" style={{ alignItems: 'flex-end' }}>
                <Btn type="submit" variant="primary" disabled={busy || !enable.team}>Enable</Btn>
              </div>
            </form>
          </Card>

          <Card title="Team workspaces" subtitle={`${teamList.length} configured`} flush>
            <Table head={['Team', 'Status', 'Features', 'PIN', 'Actions']}>
              {teamList.map((t) => (
                <tr key={t.team}>
                  <td>
                    <button type="button" className="link mono" onClick={() => navigate(`view/${t.team}`)} title={`Review ${t.team}`}>
                      {t.team}
                    </button>
                  </td>
                  <td><Badge tone={['approved', 'issued'].includes(t.status) ? 'good' : t.status === 'pending' ? 'warn' : 'bad'}>{t.status}</Badge></td>
                  <td className="tiny" title={t.features.map((f) => catalog[f] || f).join(', ')}>
                    {t.features.length
                      ? `${t.features.slice(0, 2).map((f) => catalog[f] || f).join(', ')}${
                          t.features.length > 2 ? ` +${t.features.length - 2}` : ''
                        }`
                      : '—'}
                  </td>
                  <td>{t.hasPin ? 'issued' : '—'}</td>
                  <td>
                    <div className="actions-cell">
                      <div className="row" style={{ gap: 4 }}>
                        <input
                          value={pinDraft[t.team] || ''}
                          onChange={(e) => setPinDraft({ ...pinDraft, [t.team]: sanitiseCode(e.target.value) })}
                          placeholder="PIN"
                          aria-label={`PIN for ${t.team}`}
                          autoComplete="off"
                          spellCheck={false}
                          style={{ width: 92 }}
                        />
                        <Btn size="sm" variant="ghost" onClick={() => issuePin(t.team, pinDraft[t.team])} disabled={busy}>
                          {t.hasPin ? 'Set PIN' : 'Issue PIN'}
                        </Btn>
                      </div>
                      <div className="row" style={{ gap: 4 }}>
                        <Btn
                          size="sm"
                          variant="ghost"
                          onClick={() => setFeatureDraft({ team: t.team, features: t.features })}
                        >
                          Features
                        </Btn>
                        <Btn size="sm" variant="ghost" onClick={() => navigate(`view/${t.team}`)}>Review team</Btn>
                        <Btn size="sm" variant="ghost" onClick={() => run(() => jpost(`/api/access/teams/${t.team}/revoke`, {}), 'Could not revoke')}>Revoke</Btn>
                      </div>
                    </div>
                  </td>
                </tr>
              ))}
            </Table>
            {teamList.length > 0 && (
              <p className="tiny dim">
                A PIN is issued exactly as you type it. Leave the field blank to have one generated.
              </p>
            )}
            {!teams.loading && !teams.error && !teamList.length && <Empty>No team workspaces configured.</Empty>}
          </Card>

          {featureDraft.team && (
            <Card
              title={`Features for ${featureDraft.team}`}
              subtitle={`${featureDraft.features.length} of ${Object.keys(catalog).length} enabled · the server refuses a disabled feature, not just its link`}
            >
              <div className="feature-toggles">
                {Object.entries(catalog).map(([key, label]) => (
                  <label className="inline-check" key={key}>
                    <input
                      type="checkbox"
                      checked={featureDraft.features.includes(key)}
                      onChange={(e) =>
                        setFeatureDraft((prev) => ({
                          ...prev,
                          features: e.target.checked ? [...prev.features, key] : prev.features.filter((f) => f !== key)
                        }))
                      }
                    />
                    {label}
                  </label>
                ))}
              </div>
              <div className="row wrap" style={{ gap: 6, marginTop: 8 }}>
                <Btn size="sm" variant="primary" onClick={() => saveFeatures(featureDraft.features)}>Save features</Btn>
                <Btn
                  size="sm"
                  onClick={() => setFeatureDraft((prev) => ({ ...prev, features: Object.keys(catalog) }))}
                >
                  Select all
                </Btn>
                <Btn size="sm" variant="ghost" onClick={() => setFeatureDraft((prev) => ({ ...prev, features: [] }))}>
                  Clear
                </Btn>
                {PRESETS.map(([id, label]) => (
                  <Btn key={id} size="sm" variant="ghost" onClick={() => applyPreset(id)}>
                    {label}
                  </Btn>
                ))}
                <Btn size="sm" variant="ghost" onClick={() => setFeatureDraft({ team: null, features: [] })}>Close</Btn>
              </div>
            </Card>
          )}
        </>
      )}

      {tab === 'requests' && (
        <Card title="Access requests" subtitle="approving enables the workspace; a PIN still has to be issued">
          <Table head={['Team', 'Chapter', 'Status', 'Submitted', 'Decision']}>
            {requestList.map((r) => (
              <tr key={r.id}>
                <td className="mono">{r.team}</td>
                <td className="tiny">{chapterList.find((c) => c.id === r.chapterId)?.name || '—'}</td>
                <td><Badge tone={r.status === 'pending' ? 'warn' : r.status === 'approved' ? 'good' : 'bad'}>{r.status}</Badge></td>
                <td className="tiny dim">{new Date(r.createdAt).toLocaleString()}</td>
                <td>
                  {r.status === 'pending' ? (
                    <div className="row" style={{ gap: 4 }}>
                      <Btn size="sm" variant="primary" onClick={() => run(() => jpost(`/api/access/requests/${r.id}`, { approve: true }), 'Could not approve')}>Approve</Btn>
                      <Btn size="sm" variant="ghost" onClick={() => run(() => jpost(`/api/access/requests/${r.id}`, { approve: false }), 'Could not decline')}>Decline</Btn>
                    </div>
                  ) : <span className="tiny dim">decided</span>}
                </td>
              </tr>
            ))}
          </Table>
          {!requests.loading && !requests.error && !requestList.length && <Empty>No requests.</Empty>}
        </Card>
      )}

      {tab === 'sessions' && (
        <Card title="Device sessions" subtitle="revoking a session stops it on its next request">
          <Table head={['Device', 'Kind', 'Team', 'Last seen', 'Expires', '']}>
            {sessionList.map((s) => (
              <tr key={s.id}>
                <td className="mono tiny">{s.id}</td>
                <td>{s.kind}</td>
                <td className="mono">{s.team || '—'}</td>
                <td className="tiny dim">{new Date(s.lastSeenAt).toLocaleString()}</td>
                <td className="tiny dim">{new Date(s.expiresAt).toLocaleDateString()}</td>
                <td>
                  {s.revoked ? <Badge tone="bad">revoked</Badge> : (
                    <Btn size="sm" variant="ghost" onClick={() => run(() => jdel(`/api/access/sessions/${s.id}`), 'Could not revoke')}>Revoke</Btn>
                  )}
                </td>
              </tr>
            ))}
          </Table>
          {!sessions.loading && !sessions.error && !sessionList.length && <Empty>No device sessions.</Empty>}
        </Card>
      )}

      {tab === 'audit' && (
        <Card title="Security log" subtitle="credentials, PINs and tokens are never recorded">
          <Table head={['When', 'Action', 'Actor', 'Team', 'Detail']}>
            {auditList.map((e) => (
              <tr key={e.id}>
                <td className="tiny dim">{new Date(e.at).toLocaleString()}</td>
                <td className="mono tiny">{e.action}</td>
                <td className="tiny">{e.actor_kind || '—'}{e.actor_label ? ` · ${e.actor_label}` : ''}</td>
                <td className="mono tiny">{e.team_number || '—'}</td>
                <td className="tiny dim" title={e.detail || ''}>{e.detail ? String(e.detail).slice(0, 60) : ''}</td>
              </tr>
            ))}
          </Table>
          {!audit.loading && !audit.error && !auditList.length && <Empty>No events recorded yet.</Empty>}
        </Card>
      )}

      {tab === 'season' && (
        <>
        <Card title="Season configuration" subtitle="authorization window for chapters and teams">
          <div className="kv">
            <span className="k">Season</span><span className="v">{season.data?.season?.name || access.season?.name || '—'}</span>
            <span className="k">Starts</span><span className="v">{season.data?.season?.start || '—'}</span>
            <span className="k">Ends</span><span className="v">{season.data?.season?.end ? new Date(season.data.season.end).toLocaleDateString() : 'not configured'}</span>
            <span className="k">Source</span><span className="v">{season.data?.season?.source || '—'}</span>
          </div>
          <Note tone="warn">
            Only an explicit <code>SEASON_ENDS_AT</code> deadline or a chapter&apos;s own expiry controls access.
            Upstream season registration dates do not silently disable team workspaces. Existing chapter expiries,
            approval requirements and access codes are preserved.
          </Note>
          <p className="small dim">
            Owner sessions are not limited by season expiry, though they still expire and renew on a normal schedule.
          </p>
        </Card>
        <Card title="System health" subtitle="Owner-only Project Infinity diagnostics">
          {system.error && <Note tone="warn">{system.error}</Note>}
          <div className="stat-grid"><Stat label="Discovered seasons" value={system.data?.registryCount ?? '—'} /><Stat label="Latest announced" value={system.data?.seasons?.latestAnnounced?.name || 'Unknown'} /><Stat label="Database" value={system.data?.database?.healthy ? 'Healthy' : 'Unknown'} /><Stat label="Scheduled sync" value={system.data?.schedulerConfigured ? 'Token configured' : 'Setup required'} /></div>
          <p className="tiny dim">Provider requests: {system.data?.provider?.requests ?? '—'} · cache hits: {system.data?.provider?.cacheHits ?? '—'} · last success: {system.data?.provider?.lastSuccess || 'Not recorded'} · calibration: {system.data?.calibration || 'Unknown'}</p>
          <Btn onClick={async () => { try { await jpost('/api/system/jobs/run', {}); system.reload() } catch (e) { setError(e.message); system.reload() } }}>Synchronize season registry</Btn>
          <details><summary>Official rules source review</summary><Note>Source review does not certify or activate a scoring engine. New mechanics and effective dates still require game-definition validation.</Note><p className="tiny dim">Last source sync: {rulesSources.data?.lastSync?.status || 'not run'} · {rulesSources.data?.lastSync?.code || ''}</p><Btn onClick={async () => { try { await jpost('/api/system/rules/discover', {}); rulesSources.reload(); system.reload() } catch (e) { setError(e.message); rulesSources.reload(); system.reload() } }}>Discover official manual metadata</Btn>{rulesSources.error && <Note tone="warn">{rulesSources.error}</Note>}{(rulesSources.data?.sources || []).map(source => <article className="confirm-card" key={source.id}><strong>{source.data.gameSlug} · manual {source.data.version}</strong><p className="tiny dim">Released {source.data.releaseDate || 'unverified'} · effective {source.data.effectiveDate || 'unverified'} · {source.data.status}</p><a href={source.source_url} target="_blank" rel="noreferrer">Official source document</a><p className="tiny mono" style={{ overflowWrap: 'anywhere' }}>SHA-256: {source.document_hash}</p><div className="row" style={{ gap: 8 }}><Btn size="sm" onClick={async () => { try { await jpost(`/api/system/rules/${source.id}/review`, { decision: 'source-reviewed' }); rulesSources.reload() } catch (e) { setError(e.message) } }}>Mark metadata reviewed</Btn><Btn size="sm" onClick={async () => { try { await jpost(`/api/system/rules/${source.id}/review`, { decision: 'rejected' }); rulesSources.reload() } catch (e) { setError(e.message) } }}>Reject source candidate</Btn></div></article>)}</details>
          {system.data?.discoveryPaused?.seasons && <Note tone="warn">Automatic season requests are paused after a missing or rejected server credential. Correcting the server credential resumes discovery without editing season records.</Note>}
          {system.data?.discoveryPaused?.rules && <Note tone="warn">Automatic rules requests are paused after an access denial. Review source access before deliberately retrying discovery.</Note>}
          {(system.data?.jobs || []).map(job => <p className="tiny" key={job.id}>{job.kind} · {job.status} · {job.attempts} attempts · {job.error_code || 'no recorded error'}</p>)}
          <details onToggle={e => setReviewLegacy(e.currentTarget.open)}><summary>Review unowned legacy scouting (owner only)</summary><p className="tiny dim">These records are preserved but excluded from public and team analytics because their original workspace owner cannot be established.</p>{legacyScouting.error && <Note tone="warn">{legacyScouting.error}</Note>}{(legacyScouting.data?.records || []).map((row, i) => <details key={`${row.sku}:${row.team}:${i}`}><summary>{row.sku} · {row.team}</summary><pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{row.data}</pre></details>)}</details>
        </Card>
        </>
      )}
    </div></div>
    </div>
  )
}
