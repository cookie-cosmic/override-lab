// Synthetic fixtures only. These are mathematical examples, never competition records.
import {OVERRIDE_TOURNAMENT} from '../shared/dominion/rules.js'
import {emptyStanding,applyOutcome,rankStandings} from '../shared/dominion/standings.js'
export const teams=['1A','2B','3C','4D','5E','6F','7G','8H']
export const matches=Array.from({length:16},(_,i)=>{
 const order=i%4,shift=i%2===0?0:4,pick=k=>teams[(order+k+shift)%8]
 return {key:`SYNTHETIC::Default::2::1::${i+1}`,division:'Default',round:2,matchnum:i+1,red:[pick(0),pick(1)],blue:[pick(2),pick(3)],redScore:i<8?40+i:null,blueScore:i<8?28+i:null,autoWinner:i<8?(i%2?'blue':'red'):null,awp:i<8?{red:i%2===0,blue:false}:null,completed:i<8,participationKnown:true,surrogates:[],disqualified:[],scheduled:new Date(Date.parse('2026-12-10T10:00:00Z')+i*360000).toISOString()}
})
export function fixtureConfig(patch={}) {
 const base=new Map(teams.map(t=>[t,emptyStanding(t)]))
 for(const m of matches.filter(m=>m.completed))applyOutcome(base,m,m,OVERRIDE_TOURNAMENT)
 return {teams,matches:structuredClone(matches),base:[...base.values()],rules:OVERRIDE_TOURNAMENT,profiles:Object.fromEntries(teams.map((t,i)=>[t,{mean:20+i,uncertainty:3,variation:5,awp:.4}])),team:'1A',target:4,trials:200,seed:42,elimination:false,officialOrder:rankStandings(base).map(s=>s.team),...patch}
}
export const context={sku:'SYNTHETIC',match:matches[8],side:'red',alliance:matches[8].red,partners:[matches[8].red[1]],opponents:matches[8].blue}
export const capability=(team,patch={})=>({team,revision:'r1',source:'direct-scouting',at:'2026-12-01T00:00:00Z',reference:'synthetic observation',actions:[{id:'score',label:'Observed scoring action',zone:'north',confirmed:true},{id:'backup',label:'Observed backup',zone:'south',confirmed:true,backup:true}],auto:{confirmed:true,start:'left',routine:'observed routine',occupancy:[{zone:'north',from:0,to:5,resource:'resource-A'}]},limitations:'synthetic limitation',...patch})
