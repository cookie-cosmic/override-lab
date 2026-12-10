// Isolated synthetic integration server. No external credentials or production records.
import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {fixtureConfig,teams,matches} from './dominion-fixtures.js'
import {rankStandings} from '../shared/dominion/standings.js'
process.env.VEX_DATA_DIR=mkdtempSync(join(tmpdir(),'dominion-http-'))
process.env.RECOVERY_URL=process.env.RECOVERY_KEY=process.env.SUPABASE_URL=process.env.SUPABASE_SERVICE_ROLE_KEY=''
process.env.ROBOTEVENTS_TOKEN=''
process.env.OWNER_ENTRY_CODE='offline-dominion-owner'
globalThis.fetch=async()=>{throw new Error('External requests disabled in Dominion fixture')}
const {upsertEventBundle,run}=await import('../server/db.js')
const {enableTeam}=await import('../server/access.js')
const {registerSeasons}=await import('../server/season-registry.js')
registerSeasons([{id:9001,name:'VEX V5 Robotics Competition 2026-2027: Override',start:'2026-05-01',end:'2027-05-01',program:{code:'V5RC'}},{id:9002,name:'Synthetic Bridge',start:'2027-05-01',end:'2028-05-01',program:{code:'V5RC'}}])
const config=fixtureConfig(),rankings=rankStandings(new Map(config.base.map(s=>[s.team,s]))).map(r=>({...r,rank:r.seed,division:'Default'}))
const rows=matches.map(m=>({round:2,division:'Default',matchnum:m.matchnum,scheduled:m.scheduled,red1:m.red[0],red2:m.red[1],blue1:m.blue[0],blue2:m.blue[1],red_score:m.redScore,blue_score:m.blueScore,score_details:Object.fromEntries(['red','blue'].map(side=>[side,{autonomous_win_point:m.awp?.[side],autonomous_bonus:m.autoWinner===side,_participation:m[side].map(team=>({team,surrogate:false,disqualified:false}))}]))}))
upsertEventBundle({event:{sku:'SYNTHETIC',name:'Synthetic Dominion integration fixture',season:'VEX V5 Robotics Competition 2026-2027: Override',seasonId:9001,eventType:'tournament',start:'2026-12-10',end:'2026-12-10',program:'V5RC'},teams:teams.map(number=>({number,name:`Fixture ${number}`})),matches:rows,rankings,skills:[],awards:[],videos:[],source:{provider:'synthetic-fixture',fetched_at:new Date().toISOString()}})
upsertEventBundle({event:{sku:'LEGACY-FIXTURE',name:'Synthetic legacy archive fixture',season:'VEX V5 Robotics Competition 2026-2027: Override',eventType:'tournament',start:'2026-12-10',end:'2026-12-10',program:'V5RC'},teams:teams.map(number=>({number})),matches:rows,rankings,skills:[],awards:[],videos:[]})
upsertEventBundle({event:{sku:'FUTURE-FIXTURE',name:'Synthetic unsupported future tournament',season:'Synthetic Bridge',seasonId:9002,eventType:'tournament',start:'2027-12-10',end:'2027-12-10',program:'V5RC'},teams:teams.map(number=>({number})),matches:rows,rankings,skills:[],awards:[],videos:[]})
for(const [team,features]of [['1A',null],['3C',null],['8H',['scouting']]]){
 enableTeam(null,team,features?{features}:{preset:'full'})
 const token=`dominion-fixture-${team}`,at=new Date().toISOString()
 run('INSERT INTO device_sessions(id,kind,team_number,created_at,last_seen_at,expires_at) VALUES(?,?,?,?,?,?)',createHash('sha256').update(token).digest('hex'),'team',team,at,at,'2099-01-01T00:00:00Z')
}
for(const [kind,token]of [['chapter','dominion-chapter'],['owner','dominion-owner']]){
 const at=new Date().toISOString()
 run('INSERT INTO device_sessions(id,kind,created_at,last_seen_at,expires_at) VALUES(?,?,?,?,?)',createHash('sha256').update(token).digest('hex'),kind,at,at,'2099-01-01T00:00:00Z')
}
await import('../server/index.js')
