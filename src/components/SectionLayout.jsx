import React, { useEffect, useRef, useState } from 'react'

// A local outline of the actual mounted analytical surfaces. No records or calculations
// are copied into navigation. Panels stay mounted while users move between sections.
export default function SectionLayout({ children, label = 'On this page', className = '' }) {
 const root = useRef(null)
 const [sections, setSections] = useState([])
 const [active, setActive] = useState('')
 useEffect(() => {
  let scheduled = 0
  let intersection
  const refresh = () => {
   cancelAnimationFrame(scheduled)
   scheduled = requestAnimationFrame(() => {
    const nodes = [...root.current.querySelectorAll('.section-content > .card, .section-content > .panel-group, .section-content > details, .section-content > .section-block')]
    const next = nodes.map((node, i) => {
     const title = node.querySelector('h2, summary, h3')?.textContent?.trim()
     if (!title) return null
     if (!node.id) node.id = 'section-' + label.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '-' + i
     return { id: node.id, title, node }
    }).filter(Boolean)
    setSections(previous => JSON.stringify(previous.map(({id,title})=>({id,title}))) === JSON.stringify(next.map(({id,title})=>({id,title}))) ? previous : next)
    intersection?.disconnect()
    intersection = new IntersectionObserver(entries => {
     const visible = entries.filter(entry => entry.isIntersecting).sort((a,b) => a.boundingClientRect.top-b.boundingClientRect.top)
     if(visible[0]) setActive(visible[0].target.id)
    }, {rootMargin:'-5% 0px -60% 0px'})
    next.forEach(item => intersection.observe(item.node))
   })
  }
  refresh()
  const observer = new MutationObserver(refresh)
  observer.observe(root.current.querySelector('.section-content'),{childList:true,subtree:true,characterData:true})
  return () => {observer.disconnect();intersection?.disconnect();cancelAnimationFrame(scheduled)}
 }, [label])
 const jump = id => {
  setActive(id)
  const node = document.getElementById(id)
  node?.scrollIntoView({block:'start',behavior:'auto'})
  const heading=node?.querySelector('h2,summary,h3')
  if(heading){heading.tabIndex=-1;heading.focus({preventScroll:true})}
 }
 return <div ref={root} className={'section-layout '+className}>
  <nav className="section-outline" aria-label={label}><span className="section-outline-label">{label}</span>{sections.map(item => <button key={item.id} type="button" aria-current={active===item.id?'location':undefined} onClick={()=>jump(item.id)}>{item.title}</button>)}</nav>
  <div className="section-content">{children}</div>
 </div>
}

export function SectionRail({ items, value, onChange, label }) {
 return <nav className="section-rail" aria-label={label}>{items.map(({id,label:caption,note}) => <button key={id} type="button" aria-current={value===id?'page':undefined} className={value===id?'active':''} onClick={()=>onChange(id)}><strong>{caption}</strong>{note&&<small>{note}</small>}</button>)}</nav>
}
