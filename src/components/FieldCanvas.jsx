import React, { useId, useRef, useState } from 'react'
import { Btn } from './ui.jsx'
import { boardMarks } from '../field/board.js'

const COLORS = { red: '#ed626a', blue: '#6399ff', yellow: '#f6c453' }
const TOOLS = [['select', 'Select'], ['pen', 'Draw'], ['arrow', 'Arrow'], ['text', 'Note'], ['erase', 'Erase'], ['pan', 'Move']]
export default function FieldCanvas({ children, scenario, change, flip, setFlip }) {
  const [tool, setTool] = useState('select'), [color, setColor] = useState('red'), [text, setText] = useState('')
  const [zoom, setZoom] = useState(1), [center, setCenter] = useState([300, 300]), [draft, setDraft] = useState(null), [message, setMessage] = useState('')
  const svg = useRef(null), gesture = useRef(null), arrowId = useId().replace(/:/g, '')
  const marks = boardMarks(scenario.marks)
  const point = event => {
    const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(svg.current.getScreenCTM().inverse())
    return [Math.max(0, Math.min(600, p.x)), Math.max(0, Math.min(600, p.y))]
  }
  const start = e => {
    if (tool === 'select' || e.button !== 0 || gesture.current) return
    e.preventDefault(); e.stopPropagation()
    if (tool === 'erase') {
      const id = e.target.closest('[data-board-mark]')?.getAttribute('data-board-mark')
      if (id) change(s => { s.marks = marks.filter(m => m.id !== id) })
      return
    }
    const p = point(e)
    if (tool === 'text') {
      if (!text.trim()) { setMessage('Write a short note, then tap the field.'); return }
      change(s => { s.marks = [...marks, { id: crypto.randomUUID(), kind: 'text', color, points: [p], text: text.trim() }] }); setMessage('Note placed.'); return
    }
    e.currentTarget.setPointerCapture(e.pointerId)
    gesture.current = { pointer: e.pointerId, start: p, center, client: [e.clientX, e.clientY], mark: { id: crypto.randomUUID(), kind: tool, color, points: [p] } }
    if (tool !== 'pan') setDraft(gesture.current.mark)
  }
  const move = e => {
    const g = gesture.current
    if (!g || g.pointer !== e.pointerId) return
    if (tool === 'pan') {
      const rect = svg.current.getBoundingClientRect(), sign = flip ? -1 : 1
      const bound = 300 / zoom
      setCenter([0, 1].map((_, i) => Math.max(bound, Math.min(600 - bound, g.center[i] - sign * ([e.clientX, e.clientY][i] - g.client[i]) * 600 / (rect.width * zoom)))))
      return
    }
    const p = point(e)
    g.mark = { ...g.mark, points: tool === 'arrow' ? [g.start, p] : [...g.mark.points.slice(0, 399), p] }
    setDraft(g.mark)
  }
  const finish = (e, cancel = false) => {
    const g = gesture.current
    if (!g || g.pointer !== e.pointerId) return
    gesture.current = null; setDraft(null)
    if (!cancel && g.mark.kind !== 'pan' && g.mark.points.length > 1) change(s => { s.marks = [...marks, g.mark] })
    if (svg.current.hasPointerCapture(e.pointerId)) svg.current.releasePointerCapture(e.pointerId)
  }
  const exportImage = async () => {
    try {
      const copy = svg.current.cloneNode(true), originals = svg.current.querySelectorAll('*'), clones = copy.querySelectorAll('*')
      originals.forEach((node, i) => { const style = getComputedStyle(node); for (const prop of ['fill', 'stroke', 'color', 'font-size', 'font-family', 'stroke-width', 'opacity']) clones[i].style.setProperty(prop, style.getPropertyValue(prop)) })
      copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); copy.setAttribute('width', '1200'); copy.setAttribute('height', '1200'); copy.setAttribute('viewBox', '0 0 600 600')
      const image = new Image()
      image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(copy))
      await image.decode()
      const canvas = document.createElement('canvas'); canvas.width = canvas.height = 1200
      const ctx = canvas.getContext('2d'); ctx.fillStyle = '#0b1323'; ctx.fillRect(0, 0, 1200, 1200)
      if (flip) { ctx.translate(1200, 1200); ctx.rotate(Math.PI) }
      ctx.drawImage(image, 0, 0, 1200, 1200)
      const link = document.createElement('a'); link.href = canvas.toDataURL('image/png'); link.download = 'override-field-plan.png'; link.click(); setMessage('Field image exported.')
    } catch { setMessage('Image export failed. You can still save the plan or copy its link.') }
  }
  const renderMark = m => <g key={m.id} data-board-mark={m.id} className={`board-mark ${tool === 'erase' ? 'erasable' : ''}`}>
    {m.kind === 'text' ? <text x={m.points[0][0]} y={m.points[0][1]} fill={COLORS[m.color]} fontSize="16" fontWeight="600" stroke="#0b1323" strokeWidth="3" paintOrder="stroke">{m.text}</text> : <path d={m.points.map((p,i) => `${i ? 'L' : 'M'}${p[0]},${p[1]}`).join(' ')} fill="none" stroke={COLORS[m.color]} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" markerEnd={m.kind === 'arrow' ? `url(#${arrowId}-${m.color})` : undefined} />}
  </g>
  return <>
    <div className="board-toolbar" aria-label="Whiteboard tools">
      <div className="board-tool-group">{TOOLS.map(([id,label]) => <Btn key={id} aria-pressed={tool === id} onClick={() => { gesture.current = null; setDraft(null); setTool(id); setMessage('') }}>{label}</Btn>)}</div>
      <div className="board-tool-group">{Object.entries(COLORS).map(([id,hex]) => <button key={id} type="button" className="board-color" style={{ '--swatch': hex }} aria-label={`${id} drawing color`} aria-pressed={color === id} onClick={() => setColor(id)} />)}</div>
    </div>
    {tool === 'text' && <input aria-label="Whiteboard note" placeholder="Write a note, then tap the field" maxLength={60} value={text} onChange={e => setText(e.target.value)} />}
    <p className="board-instruction">{tool === 'select' ? 'Tap a goal to add pins. Tap a diamond to change its owner.' : tool === 'erase' ? 'Tap a line or note to erase it.' : tool === 'pan' ? 'Zoom in, then drag to move around the field.' : tool === 'text' ? 'Tap the field to place your note.' : 'Drag on the field to draw your plan.'}</p>
    <div className={`field-svg-wrap ${flip ? 'flip' : ''}`}>
      <svg ref={svg} viewBox={`${center[0] - 300 / zoom} ${center[1] - 300 / zoom} ${600 / zoom} ${600 / zoom}`} className={`field-svg board-${tool}`} role="group" aria-label="Override field" onPointerDownCapture={start} onPointerMove={move} onPointerUp={e => finish(e)} onPointerCancel={e => finish(e,true)} onClickCapture={e => { if (tool !== 'select') e.stopPropagation() }}>
        <defs>{Object.entries(COLORS).map(([id,hex]) => <marker key={id} id={`${arrowId}-${id}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 Z" fill={hex} /></marker>)}</defs>
        {children}
        {[...marks, ...(draft ? [draft] : [])].map(renderMark)}
      </svg>
    </div>
    <div className="board-toolbar board-secondary">
      <div className="board-tool-group"><Btn aria-label="Zoom out" disabled={zoom <= 1} onClick={() => { setZoom(z => Math.max(1,z - .25)); setCenter([300,300]) }}>−</Btn><span className="tiny mono">{Math.round(zoom * 100)}%</span><Btn aria-label="Zoom in" disabled={zoom >= 2.5} onClick={() => setZoom(z => Math.min(2.5,z + .25))}>+</Btn><Btn onClick={() => { setZoom(1); setCenter([300,300]) }}>Fit field</Btn></div>
      <Btn aria-pressed={flip} onClick={() => setFlip(!flip)}>Rotate field</Btn><Btn onClick={exportImage}>Export image</Btn><Btn disabled={!marks.length} onClick={() => change(s => { s.marks = [] })}>Clear drawings</Btn>
    </div>
    <p className="tiny dim" role="status">{message || `${marks.length} drawing${marks.length === 1 ? '' : 's'} · saved with this plan`}</p>
  </>
}
