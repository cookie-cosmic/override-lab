import {useLayoutEffect,useRef,useState} from 'react'

export function useChartViewport(maxWidth, available=true) {
 const ref=useRef(null),[width,setWidth]=useState(maxWidth)
 useLayoutEffect(()=>{
  if(!available||!ref.current)return
  const update=()=>setWidth(Math.max(240,Math.min(maxWidth,Math.round(ref.current.getBoundingClientRect().width))))
  update()
  const observer=new ResizeObserver(update)
  observer.observe(ref.current)
  return()=>observer.disconnect()
 },[maxWidth,available])
 return [ref,width]
}

// Animate geometry between two actual rendered data states. The final DOM always
// contains the exact computed path. Different point counts use a short crossfade.
export function useChartMotion(ref, identity) {
 const previous=useRef(new Map())
 useLayoutEffect(()=>{
  const node=ref.current
  if(!node)return
  const reduce=document.documentElement.dataset.motion==='reduced'||matchMedia('(prefers-reduced-motion: reduce)').matches
  const animations=[]
  const current=new Map()
  node.querySelectorAll('path.apex-chart-line, rect[data-chart-bar], text[data-axis-label]').forEach((element,index)=>{
   const key=element.tagName+':'+index
   const attributes=element.tagName==='path'?['d']:element.tagName==='rect'?['y','height']:['x','y']
   const values=Object.fromEntries(attributes.map(name=>[name,element.getAttribute(name)]))
   current.set(key,values)
   const old=previous.current.get(key)
   if(!old||reduce||!element.animate)return
   if(element.tagName==='path'&&old.d!==values.d){
    const same=(old.d?.match(/[ML]/g)||[]).length===(values.d?.match(/[ML]/g)||[]).length
    try{animations.push(element.animate(same?[{d:`path("${old.d}")`},{d:`path("${values.d}")`}]:[{opacity:.25},{opacity:1}],{duration:400,easing:'cubic-bezier(.22,1,.36,1)'}))}catch{}
   }else if(element.tagName==='text'){
    const dx=Number(old.x)-Number(values.x),dy=Number(old.y)-Number(values.y)
    if(dx||dy)animations.push(element.animate([{transform:`translate(${dx}px,${dy}px)`,opacity:.5},{transform:'translate(0,0)',opacity:1}],{duration:300,easing:'cubic-bezier(.22,1,.36,1)'}))
   }else if(element.tagName==='rect'&&old.height!==values.height){
    const ratio=Number(values.height)?Number(old.height)/Number(values.height):1
    animations.push(element.animate([{transform:`scaleY(${ratio})`},{transform:'scaleY(1)'}],{duration:400,easing:'cubic-bezier(.22,1,.36,1)'}))
   }
  })
  previous.current=current
  return()=>animations.forEach(animation=>animation.cancel())
 },[identity])
}
