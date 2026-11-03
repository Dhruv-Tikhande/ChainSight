import { useEffect, useRef, useState } from 'react'
import cytoscape from 'cytoscape'
import { Maximize2, Minus, Plus } from 'lucide-react'

const STYLE = [
  {
    selector: 'node',
    style: {
      width: 'data(size)', height: 'data(size)', 'background-color': 'data(color)',
      'background-opacity': 'data(op)', 'border-width': 'data(bw)', 'border-color': 'data(bc)',
      label: 'data(lbl)', 'font-size': 10.5, 'font-family': 'Public Sans Variable, system-ui, sans-serif',
      color: '#14212c', 'text-background-color': '#ffffff', 'text-background-opacity': 0.85,
      'text-background-padding': 1.5, 'z-index': 'data(z)', 'min-zoomed-font-size': 7,
    },
  },
  { selector: 'node[tier=0]', style: { shape: 'round-rectangle', 'text-halign': 'left', 'text-valign': 'center', 'text-margin-x': -5 } },
  { selector: 'node[tier=1]', style: { shape: 'ellipse', 'text-halign': 'center', 'text-valign': 'top', 'text-margin-y': -4 } },
  { selector: 'node[tier=2]', style: { shape: 'hexagon', 'text-halign': 'center', 'text-valign': 'top', 'text-margin-y': -4 } },
  { selector: 'node[tier=3]', style: { shape: 'diamond', 'text-halign': 'right', 'text-valign': 'center', 'text-margin-x': 5 } },
  { selector: 'edge', style: { width: 'data(w)', 'line-color': 'data(ec)', opacity: 'data(eo)', 'curve-style': 'bezier' } },
]

/**
 * Cytoscape wrapper.  The parent supplies pure style functions; this component applies
 * them, handles selection / neighbourhood highlighting, layouts and zoom controls.
 */
export default function NetworkGraph({
  nodes, edges, nodeStyle, edgeStyle, selectedId, onSelect, layout = 'tiered',
  hiddenTiers, focusId, height = 620, renderHover,
}) {
  const box = useRef(null)
  const cyRef = useRef(null)
  const onSelectRef = useRef(onSelect)
  const [hover, setHover] = useState(null)
  onSelectRef.current = onSelect

  // build the graph once per data set
  useEffect(() => {
    const cy = cytoscape({
      container: box.current,
      elements: [
        ...nodes.map((n) => ({ data: { id: n.id, tier: n.tier, size: 10, color: '#8b9aa7', op: 1, bw: 0, bc: '#fff', lbl: '', z: 1 }, position: { x: n.x, y: n.y } })),
        ...edges.map((e, i) => ({ data: { id: `e${i}`, idx: i, source: e.source, target: e.target, w: 1, ec: '#b8c4cf', eo: 0.4 } })),
      ],
      style: STYLE, layout: { name: 'preset' }, minZoom: 0.12, maxZoom: 3.5, wheelSensitivity: 0.3,
    })
    cy.on('tap', 'node', (e) => onSelectRef.current?.(e.target.id()))
    cy.on('tap', (e) => { if (e.target === cy) onSelectRef.current?.(null) })
    cy.on('mouseover', 'node', (e) => {
      const p = e.target.renderedPosition()
      setHover({ id: e.target.id(), x: p.x, y: p.y })
    })
    cy.on('mouseout', 'node', () => setHover(null))
    cyRef.current = cy
    cy.fit(undefined, 24)
    return () => { cy.destroy(); cyRef.current = null }
  }, [nodes, edges])

  // apply styles + selection highlighting
  useEffect(() => {
    const cy = cyRef.current
    if (!cy) return
    const byId = new Map(nodes.map((n) => [n.id, n]))
    const sel = selectedId ? cy.getElementById(selectedId) : null
    const hood = sel && sel.nonempty() ? sel.closedNeighborhood() : null
    cy.batch(() => {
      cy.nodes().forEach((n) => {
        const st = nodeStyle(byId.get(n.id()))
        let op = st.op ?? 1
        if (hood && !hood.contains(n)) op *= 0.18
        n.data({ size: st.size, color: st.color, op, bw: st.bw ?? 0, bc: st.bc ?? '#fff', lbl: hood && !hood.contains(n) ? '' : st.label || '', z: (st.z ?? 1) + (hood && hood.contains(n) ? 50 : 0) })
        n.style('display', hiddenTiers?.has(n.data('tier')) ? 'none' : 'element')
      })
      cy.edges().forEach((e) => {
        const st = edgeStyle(edges[e.data('idx')])
        let eo = st.opacity
        if (hood) eo = hood.contains(e) ? Math.max(eo, 0.75) : 0.04
        e.data({ w: st.width, ec: st.color, eo })
      })
      if (sel && sel.nonempty()) sel.data({ bw: 3, bc: '#14212c' })
    })
  }, [nodes, edges, nodeStyle, edgeStyle, selectedId, hiddenTiers])

  // layout switch
  useEffect(() => {
    const cy = cyRef.current
    if (!cy) return
    if (layout === 'tiered') {
      cy.batch(() => nodes.forEach((n) => cy.getElementById(n.id).position({ x: n.x, y: n.y })))
      cy.fit(undefined, 24)
    } else {
      cy.layout({ name: 'cose', animate: false, nodeRepulsion: () => 12000, idealEdgeLength: () => 70, numIter: 900, randomize: true, fit: true, padding: 24 }).run()
    }
  }, [layout, nodes])

  // centre on a requested node
  useEffect(() => {
    const cy = cyRef.current
    if (!cy || !focusId) return
    const n = cy.getElementById(focusId.id)
    if (n.nonempty()) cy.animate({ center: { eles: n }, zoom: Math.max(cy.zoom(), 0.9) }, { duration: 350 })
  }, [focusId])

  const zoom = (f) => { const cy = cyRef.current; if (cy) cy.zoom({ level: cy.zoom() * f, renderedPosition: { x: cy.width() / 2, y: cy.height() / 2 } }) }

  return (
    <div className="relative overflow-hidden rounded-[5px] border border-line bg-white" style={{ height }}>
      <div ref={box} className="h-full w-full" role="img" aria-label="Supply chain network graph" />
      <div className="absolute right-2 top-2 flex flex-col overflow-hidden rounded border border-line bg-white">
        <button type="button" aria-label="Zoom in" className="p-1.5 hover:bg-canvas" onClick={() => zoom(1.3)}><Plus size={15} /></button>
        <button type="button" aria-label="Zoom out" className="border-t border-line p-1.5 hover:bg-canvas" onClick={() => zoom(1 / 1.3)}><Minus size={15} /></button>
        <button type="button" aria-label="Fit graph to view" className="border-t border-line p-1.5 hover:bg-canvas" onClick={() => cyRef.current?.fit(undefined, 24)}><Maximize2 size={14} /></button>
      </div>
      {hover && renderHover && (
        <div className="pointer-events-none absolute z-10 max-w-[260px] rounded bg-ink px-2.5 py-1.5 text-[12px] text-white shadow-lg"
          style={{ left: Math.min(hover.x + 14, (box.current?.clientWidth || 600) - 270), top: Math.max(hover.y - 10, 6) }}>
          {renderHover(hover.id)}
        </div>
      )}
    </div>
  )
}
