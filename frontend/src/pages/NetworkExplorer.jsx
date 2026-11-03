import { useCallback, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Zap } from 'lucide-react'
import NetworkGraph from '../components/NetworkGraph'
import { Async, DataTable, Field, PageHeader, Panel, Segmented, Select } from '../components/ui'
import { useGet } from '../lib/api'
import { fmtInt, fmtPct, fmtUsd, shorten } from '../lib/format'
import { COMMUNITY, TIERS } from '../lib/theme'

const SIZE_BY = [{ value: 'value', label: 'Value' }, { value: 'betweenness', label: 'Bridge score' }, { value: 'criticality', label: 'Criticality' }]
const COLOR_BY = [{ value: 'tier', label: 'Tier' }, { value: 'community', label: 'Community' }, { value: 'risk', label: 'Late risk' }]

const riskColor = (r) => (r > 0.25 ? '#d03b3b' : r > 0.18 ? '#ec835a' : r > 0.12 ? '#eda100' : '#6da7ec')

export default function NetworkExplorer() {
  const net = useGet('/network')
  const crit = useGet('/network/critical?top=12')
  return (
    <div className="fade-in">
      <PageHeader title="Network explorer">
        Every manufacturing site, vendor, fulfilment channel and country in the data, connected by the shipments that flow between them.
        Click any node to see who depends on it.
      </PageHeader>
      <Async state={net}>{(g) => <Explorer g={g} crit={crit.data} />}</Async>
    </div>
  )
}

function Explorer({ g, crit }) {
  const [colorBy, setColorBy] = useState('tier')
  const [sizeBy, setSizeBy] = useState('value')
  const [layout, setLayout] = useState('tiered')
  const [hidden, setHidden] = useState(() => new Set())
  const [selected, setSelected] = useState(null)
  const [focus, setFocus] = useState(null)
  const [query, setQuery] = useState('')

  const byId = useMemo(() => new Map(g.nodes.map((n) => [n.id, n])), [g])
  const maxOf = useMemo(() => ({
    value: Math.max(...g.nodes.map((n) => n.value)), betweenness: Math.max(...g.nodes.map((n) => n.betweenness)),
    criticality: 100,
  }), [g])
  const maxFlow = useMemo(() => Math.max(...g.edges.map((e) => e.flow)), [g])

  // largest nodes per tier get permanent labels so the picture stays readable
  const labelled = useMemo(() => {
    const s = new Set()
    TIERS.forEach((_, t) => g.nodes.filter((n) => n.tier === t).sort((a, b) => b.value - a.value).slice(0, t === 2 ? 10 : t === 3 ? 10 : 8).forEach((n) => s.add(n.id)))
    return s
  }, [g])

  const nodeStyle = useCallback((n) => {
    const scale = sizeBy === 'value' ? Math.sqrt(n.value / maxOf.value) : sizeBy === 'betweenness' ? Math.sqrt(n.betweenness / maxOf.betweenness) : n.criticality / 100
    const size = 9 + 30 * scale
    let color = TIERS[n.tier].color
    if (colorBy === 'community') color = COMMUNITY[n.community] || '#8b9aa7'
    if (colorBy === 'risk') color = riskColor(n.risk)
    return { size, color, op: 0.92, bw: n.articulation ? 2 : 0, bc: '#14212c', label: labelled.has(n.id) ? shorten(n.label, 22) : '', z: Math.round(size) }
  }, [colorBy, sizeBy, maxOf, labelled])

  const edgeStyle = useCallback((e) => ({ width: 0.5 + 3.2 * Math.sqrt(e.flow / maxFlow), color: '#9aabb9', opacity: 0.35 }), [maxFlow])

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase()
    return q.length < 2 ? [] : g.nodes.filter((n) => n.label.toLowerCase().includes(q)).slice(0, 8)
  }, [query, g])

  const pick = (id) => { setSelected(id); setFocus({ id, n: Date.now() }); setQuery('') }
  const sel = selected ? byId.get(selected) : null
  const toggle = (t) => setHidden((h) => { const n = new Set(h); n.has(t) ? n.delete(t) : n.add(t); return n })
  const st = g.stats

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-x-6 gap-y-1 rounded-[5px] border border-line bg-panel px-4 py-2.5 text-[13px] text-ink2">
        <span><b className="text-ink">{st.nodes}</b> nodes</span>
        <span><b className="text-ink">{st.edges}</b> links</span>
        <span><b className="text-ink">{st.communities}</b> communities (modularity {st.modularity.toFixed(2)})</span>
        <span><b className="text-ink">{st.articulation_points}</b> single points of failure <span className="text-mute">(dark outline)</span></span>
      </div>

      <div className="grid gap-4 xl:grid-cols-[1fr_320px]">
        <div>
          <NetworkGraph key="explorer" nodes={g.nodes} edges={g.edges} nodeStyle={nodeStyle} edgeStyle={edgeStyle}
            selectedId={selected} onSelect={setSelected} layout={layout} hiddenTiers={hidden} focusId={focus} height={640}
            renderHover={(id) => { const n = byId.get(id); return <div><b>{n.label}</b><div className="text-[#c9d6e0]">{TIERS[n.tier].short} · {fmtUsd(n.value)} · {fmtInt(n.shipments)} shipments</div></div> }} />
          <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1 text-[12.5px] text-ink2" aria-label="Legend">
            {TIERS.map((t, i) => (
              <span key={t.key} className="inline-flex items-center gap-1.5">
                <span className="inline-block size-3" style={{ background: colorBy === 'tier' ? t.color : '#8b9aa7', borderRadius: i === 0 ? 2 : i === 1 ? 6 : i === 2 ? 3 : 0, transform: i === 3 ? 'rotate(45deg) scale(.85)' : undefined }} />
                {t.label}
              </span>
            ))}
            <span className="text-mute">Columns run left to right: make → supply → ship → deliver.</span>
          </div>
        </div>

        <aside className="space-y-4">
          <Panel title="Find a node">
            <div className="relative">
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search vendor, site, country…" aria-label="Search nodes"
                className="w-full rounded border border-line px-2.5 py-1.5 text-[13.5px] focus:border-accent" />
              {matches.length > 0 && (
                <ul className="absolute z-20 mt-1 w-full overflow-hidden rounded border border-line bg-white shadow-md">
                  {matches.map((m) => (
                    <li key={m.id}><button type="button" onClick={() => pick(m.id)} className="flex w-full items-center justify-between px-2.5 py-1.5 text-left text-[13px] hover:bg-accent-soft">
                      <span>{shorten(m.label, 30)}</span><span className="text-[11.5px] text-mute">{TIERS[m.tier].short}</span></button></li>
                  ))}
                </ul>
              )}
            </div>
            <div className="mt-3 space-y-2.5">
              <Field label="Colour by"><Segmented label="Colour by" value={colorBy} onChange={setColorBy} options={COLOR_BY} /></Field>
              <Field label="Size by"><Segmented label="Size by" value={sizeBy} onChange={setSizeBy} options={SIZE_BY} /></Field>
              <Field label="Layout"><Segmented label="Layout" value={layout} onChange={setLayout} options={[{ value: 'tiered', label: 'Tiered' }, { value: 'force', label: 'Force-directed' }]} /></Field>
              <fieldset>
                <legend className="mb-1 text-[12.5px] font-medium text-ink2">Show tiers</legend>
                <div className="flex flex-wrap gap-x-3 gap-y-1">
                  {TIERS.map((t, i) => (
                    <label key={t.key} className="inline-flex items-center gap-1.5 text-[13px]"><input type="checkbox" checked={!hidden.has(i)} onChange={() => toggle(i)} />{t.short}</label>
                  ))}
                </div>
              </fieldset>
            </div>
          </Panel>

          <Panel title={sel ? sel.label : 'Selected node'} note={sel ? TIERS[sel.tier].label : 'Click a node in the graph'}>
            {sel ? (
              <div className="space-y-2 text-[13px]">
                <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5">
                  <Stat k="Shipment value" v={fmtUsd(sel.value)} />
                  <Stat k="Shipments" v={fmtInt(sel.shipments)} />
                  <Stat k="Late rate" v={fmtPct(sel.late_rate)} />
                  <Stat k="Connections" v={sel.degree} />
                  <Stat k="Bridge score" v={sel.betweenness.toFixed(3)} />
                  <Stat k="Community" v={`#${sel.community + 1}`} />
                  <Stat k="Value lost if it fails" v={fmtPct(sel.impact_pct, 1)} strong />
                  <Stat k="Cascade size" v={`${sel.cascade_size} nodes`} />
                </dl>
                {sel.articulation && <p className="rounded bg-serious-soft px-2 py-1 text-[12.5px] text-serious">Single point of failure: removing it splits the network.</p>}
                <Link to={`/simulator?node=${encodeURIComponent(sel.id)}`} className="mt-1 inline-flex items-center gap-1.5 rounded bg-crit px-3 py-1.5 text-[13.5px] font-semibold text-white hover:bg-[#b83030]">
                  <Zap size={14} /> Simulate failure
                </Link>
              </div>
            ) : <p className="text-[13px] text-mute">Selecting a node dims everything except its direct connections.</p>}
          </Panel>
        </aside>
      </div>

      <Panel title="Most critical nodes" note="Ranked by criticality: half simulated impact, a quarter bridge score, a quarter PageRank."
        pad={false}>
        <div className="p-3">
          {crit && (
            <DataTable maxHeight={420} onRowClick={(r) => pick(r.id)}
              columns={[
                { key: 'label', label: 'Node', render: (r) => <span className="font-medium">{shorten(r.label, 40)}</span> },
                { key: 'tier', label: 'Tier', render: (r) => TIERS[r.tier].short },
                { key: 'value', label: 'Value', align: 'right', render: (r) => fmtUsd(r.value) },
                { key: 'impact_pct', label: 'Value lost if it fails', align: 'right', render: (r) => fmtPct(r.impact_pct, 1) },
                { key: 'cascade_size', label: 'Cascade (nodes)', align: 'right' },
                { key: 'betweenness', label: 'Bridge score', align: 'right', render: (r) => r.betweenness.toFixed(3) },
                { key: 'articulation', label: 'Single point of failure', render: (r) => (r.articulation ? 'Yes' : '–') },
                { key: 'criticality', label: 'Criticality', align: 'right', render: (r) => r.criticality.toFixed(0) },
              ]}
              rows={crit} />
          )}
        </div>
      </Panel>
    </div>
  )
}

function Stat({ k, v, strong }) {
  return (
    <div>
      <dt className="text-[12px] text-mute">{k}</dt>
      <dd className={strong ? 'text-[15px] font-bold text-crit' : 'font-semibold text-ink'}>{v}</dd>
    </div>
  )
}
