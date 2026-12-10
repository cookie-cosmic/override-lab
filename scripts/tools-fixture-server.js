// Isolated tool-workflow fixture. Never reads or writes the production archive.
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
process.env.VEX_DATA_DIR = mkdtempSync(join(tmpdir(), 'override-tools-'))
process.env.RECOVERY_URL = process.env.RECOVERY_KEY = process.env.SUPABASE_URL = process.env.SUPABASE_SERVICE_ROLE_KEY = ''
process.env.ROBOTEVENTS_TOKEN = 'offline-synthetic-fixture'
process.env.OWNER_ENTRY_CODE = 'offline-fixture-owner'
// No upstream fetch or credential is needed by this fixture.
globalThis.fetch = async () => { throw new Error('External requests disabled in tool fixture') }
const { upsertEventBundle, run } = await import('../server/db.js')
const { enableTeam } = await import('../server/access.js')
const { registerSeasons } = await import('../server/season-registry.js')
registerSeasons([{ id: 9001, name: 'Synthetic Override', start: '2026-05-01', end: '2027-05-01', program: { code: 'V5RC' } }])
const teams = ['1A','2B','3C','4D','5E','6F']
const event = { sku: 'TOOL-FIXTURE', name: 'Synthetic tools event', season: 'Synthetic Override', start: '2026-12-09', end: '2026-12-10', program: 'V5RC' }
upsertEventBundle({ event, teams: teams.map((number,i) => ({ number, name: `Fixture robot ${i+1}`, grade: 'High School' })), matches: Array.from({length: 15}, (_,i) => ({ round: 2, matchnum: i+1, scheduled: new Date(Date.now() + (i-11)*360000).toISOString(), field: 'Field 1', red1: '1A', red2: teams[i%2 ? 4 : 1], blue1: '3C', blue2: teams[i%2 ? 5 : 3], red_score: i<12 ? 32+i : null, blue_score: i<12 ? 28+i : null })), rankings: [], awards: [], skills: [], videos: [] })
for (const number of teams) {
  enableTeam(null, number, {preset:'full'})
  const profile = { team:number, seasonId:9001, season:'Synthetic Override', matches:12, avgScore:40, avgMargin:4, winRate:.6, sd:7, cv:.175, identity:{number,name:`Fixture ${number}`,grade:'High School'}, events:[] }
  run('INSERT OR REPLACE INTO team_history(team,season,data,fetched_at) VALUES(?,?,?,?)', number,'9001',JSON.stringify(profile),new Date().toISOString())
}
run('INSERT INTO device_sessions(id,kind,team_number,created_at,last_seen_at,expires_at) VALUES(?,?,?,?,?,?)',createHash('sha256').update('tools-fixture-session').digest('hex'),'team','1A',new Date().toISOString(),new Date().toISOString(),'2099-01-01T00:00:00Z')
await import('../server/index.js')
