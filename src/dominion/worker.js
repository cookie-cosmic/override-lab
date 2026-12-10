import { simulateTournament, matchImportance } from '../../shared/dominion/engine.js'
self.onmessage = async ({data}) => {
  const {id,config,kind,keys}=data
  try {
    const progress = progress => self.postMessage({id,progress})
    const result = kind==='importance' ? await matchImportance(config,keys,progress) : kind==='compare' ? { baseline: await simulateTournament({...config,overrides:[],adjustments:{},draft:{...config.draft,unavailable:[]}},progress), scenario: await simulateTournament(config,progress) } : await simulateTournament(config,progress)
    self.postMessage({id,result})
  } catch(error) { self.postMessage({id,error:error.message}) }
}
