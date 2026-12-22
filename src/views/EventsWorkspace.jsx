import React from 'react'
import Tournaments from './Tournaments.jsx'
import DataPage from './DataPage.jsx'
import Rules from './Rules.jsx'
import {useAccess} from '../access/AccessContext.jsx'
import {useApi} from '../api.js'
import {Card,Empty,ErrorBox,Loading,Badge,Table} from '../components/ui.jsx'
import {navigate} from '../router.js'
import {SectionRail} from '../components/SectionLayout.jsx'

function SeasonRegistry(){
 const {data,loading,error,reload}=useApi('/api/seasons')
 if(loading&&!data)return <Loading label="Reading season registry…"/>
 if(error&&!data)return <ErrorBox error={error} onRetry={reload}/>
 return <Card title="Season registry" subtitle="Published season metadata and reviewed game support">
 {error&&<ErrorBox error={error} onRetry={reload}/>}
 <Table head={['Season','Program','Dates','Verification']}>{(data?.seasons||[]).map(season=><tr key={season.registryId||season.id}><td><strong>{season.name}</strong><div className="tiny dim">ID {season.id}</div></td><td>{season.program||'V5RC'}</td><td>{season.start?new Date(season.start).toLocaleDateString():'Not published'} – {season.end?new Date(season.end).toLocaleDateString():'Not published'}</td><td><Badge>{season.verification||'Unverified metadata'}</Badge></td></tr>)}</Table>
 <p className="small dim">Season metadata does not certify a game model. Unsupported games keep official browsing available while tactical models remain gated.</p>
 </Card>
}
export default function EventsWorkspace({query,sku,navigate:dataGo}){
 const {isOwner}=useAccess()
 const section=query?.get('section')||'discover'
 const items=[{id:'discover',label:'Find competitions',note:'Season discovery, favorites and results'},{id:'registry',label:'Seasons & game support',note:'Official metadata and model boundaries'},{id:'rules',label:'Rules & Q&A',note:'Definitions and official references'},...(isOwner?[{id:'archive',label:'Archive & imports',note:'Authorized data administration'}]:[])]
 const choose=id=>navigate('events?'+new URLSearchParams({...Object.fromEntries(query||[]),section:id}))
 return <div className="events-workspace"><SectionRail items={items} value={section} onChange={choose} label="Events and data sections"/><div className="events-workspace-content">
 {section==='discover'&&<Tournaments/>}
 {section==='registry'&&<SeasonRegistry/>}
 {section==='rules'&&<Rules/>}
 {section==='archive'&&(isOwner?<DataPage sku={sku} navigate={dataGo}/>:<Empty>Archive administration requires an owner session.</Empty>)}
 {!items.some(item=>item.id===section)&&section!=='archive'&&<Empty>Choose an Events & Data section.</Empty>}
 </div></div>
}
