import { getSession } from '../api.js'
const PREFIX='override-lab:dominion-encrypted:'
async function sessionKey(session) {
  const material=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(`dominion-offline-v1:${session}`))
  return crypto.subtle.importKey('raw',material,'AES-GCM',false,['encrypt','decrypt'])
}
const bytes = text => Uint8Array.from(atob(text),c=>c.charCodeAt(0))
const b64 = data => btoa(Array.from(new Uint8Array(data),b=>String.fromCharCode(b)).join(''))
export async function saveOffline(scope,value) {
  const session=getSession(); if(!session) throw new Error('An authorized session is required for private offline storage')
  const iv=crypto.getRandomValues(new Uint8Array(12)),key=await sessionKey(session)
  const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:new TextEncoder().encode(scope)},key,new TextEncoder().encode(JSON.stringify({value,savedAt:new Date().toISOString()})))
  if(session!==getSession()) throw new Error('Workspace changed during offline save')
  localStorage.setItem(PREFIX+scope,JSON.stringify({iv:b64(iv),data:b64(ciphertext)}))
}
export async function readOffline(scope) {
  const session=getSession(); if(!session) return null
  try {
    const record=JSON.parse(localStorage.getItem(PREFIX+scope)||'null'); if(!record)return null
    const key=await sessionKey(session),plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes(record.iv),additionalData:new TextEncoder().encode(scope)},key,bytes(record.data))
    if(session!==getSession())return null
    return JSON.parse(new TextDecoder().decode(plain))
  } catch {return null}
}
export function clearOffline() { for(const key of Object.keys(localStorage)) if(key.startsWith(PREFIX)) localStorage.removeItem(key) }
