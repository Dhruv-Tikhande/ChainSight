import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Pause, Play, RotateCcw } from 'lucide-react'
import NetworkGraph from '../components/NetworkGraph'
import Plot from '../components/Plot'
import { Async, Button, DataTable, Field, PageHeader, Panel, Segmented } from '../components/ui'
import { post, useGet } from '../lib/api'
import { fmtInt, fmtPct, fmtUsd, shorten } from '../lib/format'
import { C, STATUS, TIERS } from '../lib/theme'

const DEFAULT_NODE = 'V:SCMS from RDC'

export default function Simulator() {
  const net = useGet('/network')
  const crit = useGet('/network/critical?top=8')
  return (
    <div className="fade-in">
      <PageHeader title="Disruption simulator">
        Pick any site, vendor, channel or country and see what breaks if it fails: who runs short, which countries lose supply
        and what could be re-routed.
      </PageHeader>
      <Async state={net}>{(g) => <Sim g={g} crit={crit.data || []} />}</Async>
    </div>
  )
}

function Sim({ g, crit }) {
  const [params, setParams] = useSearchParams()
  const nodeId = params.get('node') && g.nodes.some((n) => n.id === params.get('node')) ? params.get('node') : DEFAULT_NODE
  const [theta, setTheta] = useState(0.5)
  const [surge, setSurge] = useState(0.5)
  const [res, setRes] = useState(null)
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  const [round, setRound] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [tab, setTab] = useState('rounds')
  const [selected, setSelected] = useState(null)
  const timer = useRef(null)

  const byId = useMemo(() => new Map(g.nodes.map((n) => [n.id, n])), [g])
  const groups = useMemo(() => TIERS.map((t, i) => ({ t, nodes: g.nodes.filter((n) => n.tier === i).sort((a, b) => a.label.localeCompare(b.label)) })), [g])
  const maxFlow = useMemo(() => Math.max(...g.edges.map((e) => e.flow)), [g])

  // run the simulation (debounced) whenever the inputs change
  useEffect(() => {
    const ctrl = new AbortController()
    setBusy(true)
    const t = setTimeout(() => {
      post('/simulate', { node_id: nodeId, theta, surge }, ctrl.signal)
        .then((r) => { setRes(r); setErr(null); setRound(r.summary.depth); setPlaying(false) })
        .catch((e) => { if (e.name !== 'AbortError') setErr(e) })
        .finally(() => setBusy(false))
    }, 220)
    return () => { clearTimeout(t); ctrl.abort() }
  }, [nodeId, theta, surge])

  // step-by-step playback of the cascade
  useEffect(() => {
    if (!playing || !res) return undefined
    timer.current = setInterval(() => {
      setRound((r) => {
        if (r >= res.summary.depth) { setPlaying(false); return r }
        return r + 1
      })
    }, 1100)
    return () => clearInterval(timer.current)
  }, [playing, res])

  const play = () => { if (!res) return; setRound(0); setPlaying(true) }

  const statusAt = useCallback((id) => {
    if (!res) return 'ok'
    const s = res.node_status[id]
    if (!s) return 'ok'
    if ((s.status === 'origin') || (s.status === 'failed' && s.round <= round)) return s.status === 'origin' ? 'origin' : 'failed'
    if (s.status === 'degraded' && round >= res.summary.depth) return 'degraded'
    return 'ok'
  }, [res, round])

  const nodeStyle = useCallback((n) => {
    const st = statusAt(n.id)
    const base = 9 + 22 * Math.sqrt(n.value / 1.1e9)
    if (st === 'origin') return { size: base + 8, color: STATUS.origin.color, op: 1, bw: 4, bc: '#14212c', label: shorten(n.label, 26), z: 99 }
    if (st === 'failed') return { size: base + 3, color: STATUS.failed.color, op: 1, bw: 1.5, bc: '#7d1f1f', label: shorten(n.label, 22), z: 80 }
    if (st === 'degraded') return { size: base, color: STATUS.degraded.color, op: 1, bw: 0, label: '', z: 40 }
    return { size: base, color: TIERS[n.tier].color, op: res ? 0.32 : 0.85, bw: 0, label: '', z: 1 }
  }, [statusAt, res])

  const edgeStyle = useCallback((e) => {
    const a = statusAt(e.source), b = statusAt(e.target)
    const dead = a === 'origin' || a === 'failed' || b === 'origin' || b === 'failed'
    const w = 0.5 + 3 * Math.sqrt(e.flow / maxFlow)
    return dead ? { width: w + 0.6, color: C.crit, opacity: 0.6 } : { width: w, color: '#9aabb9', opacity: res ? 0.1 : 0.3 }
  }, [statusAt, maxFlow, res])

  const s = res?.summary
  const origin = byId.get(nodeId)

  return (
    <div className="space-y-4">
      {/* controls */}
      <div className="rounded-[5px] border border-line bg-panel p-3">
        <div className="grid gap-4 lg:grid-cols-[minmax(260px,1.1fr)_1fr_1fr_auto] lg:items-end">
          <Field label="Node that fails">
            <select value={nodeId} onChange={(e) => setParams({ node: e.target.value })}
              className="w-full rounded border border-line bg-white px-2.5 py-1.5 text-[13.5px] focus:border-accent">
              {groups.map(({ t, nodes }) => (
                <optgroup key={t.key} label={t.label}>
                  {nodes.map((n) => <option key={n.id} value={n.id}>{n.label}</option>)}
                </optgroup>
              ))}
            </select>
          </Field>
          <Field label={`Failure threshold: ${fmtPct(theta, 0)} of inbound value lost`} hint="Lower = a fragile network where a smaller loss already causes failure.">
            <input type="range" min="0.1" max="1" step="0.05" value={theta} onChange={(e) => setTheta(Number(e.target.value))} className="w-full" aria-label="Failure threshold" />
          </Field>
          <Field label={`Backup capacity: ${fmtPct(surge, 0)} surge`} hint="How much extra volume surviving vendors can absorb.">
            <input type="range" min="0" max="1" step="0.05" value={surge} onChange={(e) => setSurge(Number(e.target.value))} className="w-full" aria-label="Backup surge capacity" />
          </Field>
          <div className="flex gap-2">
            <Button onClick={play} disabled={!res || s.depth === 0} variant="danger">{playing ? <Pause size={14} /> : <Play size={14} />} Play cascade</Button>
            <Button variant="ghost" onClick={() => { setPlaying(false); setRound(res?.summary.depth ?? 0) }} aria-label="Show final state"><RotateCcw size={14} /></Button>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2 text-[12.5px]">
          <span className="text-mute">Try:</span>
          {crit.map((c) => (
            <button key={c.id} type="button" onClick={() => setParams({ node: c.id })}
              className={`rounded-full border px-2.5 py-0.5 ${c.id === nodeId ? 'border-crit bg-crit-soft text-crit' : 'border-line text-ink2 hover:bg-canvas'}`}>
              {shorten(c.label, 28)}
            </button>
          ))}
        </div>
      </div>

      {err && <div role="alert" className="rounded border border-crit/30 bg-crit-soft p-3 text-crit">{String(err.message)}</div>}

      <div className="grid gap-4 xl:grid-cols-[1fr_360px]">
        <div>
          <NetworkGraph key="sim" nodes={g.nodes} edges={g.edges} nodeStyle={nodeStyle} edgeStyle={edgeStyle}
            selectedId={selected} onSelect={setSelected} height={620}
            renderHover={(id) => {
              const n = byId.get(id); const st = res?.node_status[id]
              return <div><b>{n.label}</b><div className="text-[#c9d6e0]">{TIERS[n.tier].short} · {fmtUsd(n.value)}</div>
                {st && st.status !== 'ok' && <div className="mt-0.5">{st.status === 'degraded' ? `Degraded: loses ${fmtPct(st.lost_share, 0)} of inbound` : st.status === 'origin' ? 'Origin of failure' : `Fails in round ${st.round} (lost ${fmtPct(st.lost_share, 0)} of inbound)`}</div>}</div>
            }} />
          {res && (
            <div className="mt-2 flex flex-wrap items-center gap-4 rounded-[5px] border border-line bg-panel px-3 py-2">
              <label className="flex items-center gap-2 text-[13px] text-ink2">
                Round
                <input type="range" min="0" max={s.depth} step="1" value={round} onChange={(e) => { setPlaying(false); setRound(Number(e.target.value)) }} aria-label="Cascade round" disabled={s.depth === 0} />
                <b className="w-24 text-ink">{round === 0 ? 'Origin only' : `Round ${round} of ${s.depth}`}</b>
              </label>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-ink2">
                {[['origin', 'Origin'], ['failed', 'Failed'], ['degraded', 'Degraded']].map(([k, l]) => (
                  <span key={k} className="inline-flex items-center gap-1.5"><span className="inline-block size-3 rounded-full" style={{ background: STATUS[k].color, outline: k === 'origin' ? '2px solid #14212c' : 'none' }} />{l}</span>
                ))}
                <span className="inline-flex items-center gap-1.5"><span className="inline-block size-3 rounded-full bg-[#8b9aa7] opacity-50" />Unaffected</span>
              </div>
            </div>
          )}
        </div>

        {/* impact summary */}
        <aside className={`space-y-4 ${busy ? 'opacity-60' : ''}`} aria-live="polite">
          {s ? (
            <>
              <section className="rounded-[5px] border border-crit/25 bg-panel">
                <div className="border-b border-line px-4 py-3">
                  <div className="text-[12.5px] text-mute">If <b className="text-ink">{origin.label}</b> fails</div>
                  <div className="mt-1 flex items-baseline gap-2">
                    <span className="text-[46px] font-extrabold leading-none text-crit">{fmtPct(s.disruption_pct, 0)}</span>
                    <span className="text-[13.5px] text-ink2">of shipment value is disrupted ({fmtUsd(s.value_lost)})</span>
                  </div>
                  <div className="mt-3 flex h-2.5 overflow-hidden rounded-sm bg-canvas" title="Direct loss vs cascade loss">
                    <div style={{ width: `${(100 * s.direct_value) / s.total_value}%`, background: C.crit }} />
                    <div style={{ width: `${(100 * s.cascade_value) / s.total_value}%`, background: C.serious, marginLeft: 2 }} />
                  </div>
                  <div className="mt-1 flex gap-4 text-[12px] text-mute">
                    <span><span className="mr-1 inline-block size-2 rounded-sm" style={{ background: C.crit }} />Direct {fmtUsd(s.direct_value)}</span>
                    <span><span className="mr-1 inline-block size-2 rounded-sm" style={{ background: C.serious }} />Cascade {fmtUsd(s.cascade_value)}</span>
                  </div>
                </div>
                <dl className="grid grid-cols-2 gap-px bg-line">
                  <Cell k="Nodes failed" v={`${s.nodes_failed}`} sub={`${s.nodes_degraded} degraded · ${s.depth} round${s.depth === 1 ? '' : 's'} deep`} />
                  <Cell k="Countries cut off" v={`${s.countries_cut_off} of ${s.countries_total}`} sub={`${s.countries_affected} affected`} />
                  <Cell k="Shipments lost" v={fmtInt(s.shipments_lost)} sub={`of ${fmtInt(s.shipments_total)}`} />
                  <Cell k="Network pieces" v={`${res.fragmentation.components_before} → ${res.fragmentation.components_after}`} sub={`largest holds ${fmtPct(res.fragmentation.largest_share_after, 0)} of nodes`} />
                  <Cell k="Recoverable" v={fmtPct(res.recovery.recoverable_pct, 0)} sub={`${fmtUsd(res.recovery.recoverable_value)} via backups`} good />
                  <Cell k="Failed by tier" v={TIERS.map((t, i) => s.failed_by_tier[t.key]).join(' · ')} sub="site · vendor · channel · country" />
                </dl>
              </section>
              {res.by_country.length > 0 && (
                <Panel title="Hardest-hit countries" note="Share of each country's supply lost">
                  <ul className="space-y-1.5">
                    {res.by_country.slice().sort((a, b) => b.lost_pct - a.lost_pct || b.lost_value - a.lost_value).slice(0, 6).map((c) => (
                      <li key={c.country} className="grid grid-cols-[110px_1fr_44px] items-center gap-2 text-[13px]">
                        <span className="truncate">{c.country}</span>
                        <span className="h-2 overflow-hidden rounded-sm bg-canvas"><span className="block h-full" style={{ width: `${c.lost_pct * 100}%`, background: c.status === 'cut_off' ? C.crit : C.serious }} /></span>
                        <span className="text-right font-semibold">{fmtPct(c.lost_pct, 0)}</span>
                      </li>
                    ))}
                  </ul>
                </Panel>
              )}
            </>
          ) : <Panel><p className="text-mute">Running simulation…</p></Panel>}
        </aside>
      </div>

      {res && (
        <Panel pad={false}
          title="Details"
          actions={<Segmented label="Detail view" value={tab} onChange={setTab} options={[
            { value: 'rounds', label: 'Cascade rounds' }, { value: 'countries', label: 'Affected countries' },
            { value: 'recovery', label: 'Recovery plan' }, { value: 'stress', label: 'Stress test' }]} />}>
          <div className="p-4">
            {tab === 'rounds' && <Rounds res={res} />}
            {tab === 'countries' && <Countries res={res} />}
            {tab === 'recovery' && <Recovery res={res} surge={surge} />}
            {tab === 'stress' && <Stress theta={theta} />}
          </div>
        </Panel>
      )}
    </div>
  )
}

function Cell({ k, v, sub, good }) {
  return (
    <div className="bg-panel px-4 py-2.5">
      <dt className="text-[12px] text-mute">{k}</dt>
      <dd className={`text-[18px] font-bold leading-snug ${good ? 'text-good' : 'text-ink'}`}>{v}</dd>
      {sub && <div className="text-[12px] text-mute">{sub}</div>}
    </div>
  )
}

function Rounds({ res }) {
  return (
    <div className="space-y-3">
      <p className="text-[13px] text-ink2">
        Round 0 is the node you chose. In each later round, a node fails if at least {fmtPct(res.params.theta, 0)} of the value flowing into it came from nodes that already failed.
      </p>
      {res.rounds.map((r) => (
        <div key={r.round} className="grid gap-2 sm:grid-cols-[110px_1fr]">
          <div className="text-[13px] font-semibold text-ink">{r.round === 0 ? 'Origin' : `Round ${r.round}`}<div className="text-[12px] font-normal text-mute">{r.nodes.length} node{r.nodes.length === 1 ? '' : 's'}</div></div>
          <div className="flex flex-wrap gap-1.5">
            {r.nodes.map((n) => (
              <span key={n.id} className="inline-flex items-center gap-1.5 rounded border border-line bg-canvas px-2 py-0.5 text-[12.5px]">
                <span className="inline-block size-2.5" style={{ background: TIERS[n.tier].color, borderRadius: n.tier === 1 ? 6 : n.tier === 0 ? 2 : 0, transform: n.tier === 3 ? 'rotate(45deg) scale(.85)' : undefined }} />
                {shorten(n.label, 30)}
                {r.round > 0 && <span className="text-mute">lost {fmtPct(n.lost_share, 0)}</span>}
              </span>
            ))}
          </div>
        </div>
      ))}
      {res.degraded.length > 0 && (
        <div className="grid gap-2 border-t border-line pt-3 sm:grid-cols-[110px_1fr]">
          <div className="text-[13px] font-semibold text-ink">Degraded<div className="text-[12px] font-normal text-mute">lose some supply, keep running</div></div>
          <div className="flex flex-wrap gap-1.5">
            {res.degraded.slice(0, 18).map((n) => (
              <span key={n.id} className="inline-flex items-center gap-1.5 rounded border border-serious/30 bg-serious-soft px-2 py-0.5 text-[12.5px]">
                {shorten(n.label, 28)} <span className="text-serious">−{fmtPct(n.lost_share, 0)}</span>
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

function Countries({ res }) {
  const rows = res.by_country.slice(0, 15).slice().reverse()
  if (!rows.length) return <p className="text-mute">No country loses supply in this scenario.</p>
  const trace = (status, name, color) => {
    const r = rows.filter((x) => x.status === status)
    return { type: 'bar', orientation: 'h', name, y: r.map((x) => x.country), x: r.map((x) => x.lost_value), marker: { color },
      customdata: r.map((x) => x.lost_pct), hovertemplate: '%{y}<br>%{x:$,.0f} lost (%{customdata:.0%} of its supply)<extra></extra>' }
  }
  return (
    <div className="grid gap-4 lg:grid-cols-[1.3fr_1fr]">
      <Plot label="Value lost by country" height={Math.max(260, rows.length * 24 + 60)}
        data={[trace('cut_off', 'Cut off (100% lost)', C.crit), trace('degraded', 'Degraded (partial loss)', C.serious)]}
        layout={{ barmode: 'stack', margin: { l: 110, r: 10, t: 24, b: 40 }, xaxis: { tickprefix: '$', tickformat: '~s' } }} />
      <div>
        <h3 className="mb-1 text-[13px] font-semibold">Product groups hit</h3>
        <DataTable maxHeight={260} columns={[{ key: 'product_group', label: 'Product group' }, { key: 'lost_value', label: 'Value lost', align: 'right', render: (r) => fmtUsd(r.lost_value) }]} rows={res.by_product_group} />
      </div>
    </div>
  )
}

function Recovery({ res, surge }) {
  const rc = res.recovery
  if (!rc.paths.length) return <p className="text-mute">Nothing to recover: no shipments are lost.</p>
  return (
    <div className="space-y-3">
      <p className="text-[13px] text-ink2">
        With backup vendors able to absorb <b>{fmtPct(surge, 0)}</b> of their current volume on the same country and product lane, about <b className="text-good">{fmtUsd(rc.recoverable_value)}</b> ({fmtPct(rc.recoverable_pct, 0)}) of the lost value can be re-routed; <b>{fmtUsd(rc.residual_value)}</b> stays uncovered.
      </p>
      <DataTable maxHeight={420}
        columns={[
          { key: 'lane', label: 'Lane', render: (r) => <span><b>{r.country}</b> · {r.product_group}</span> },
          { key: 'lost_value', label: 'Value lost', align: 'right', render: (r) => fmtUsd(r.lost_value) },
          { key: 'rec', label: 'Re-routable', render: (r) => (
            <span className="inline-flex items-center gap-2">
              <span className="inline-block h-2 w-24 overflow-hidden rounded-sm bg-canvas"><span className="block h-full bg-good" style={{ width: `${r.recoverable_pct * 100}%` }} /></span>
              {fmtPct(r.recoverable_pct, 0)}
            </span>) },
          { key: 'alt', label: 'Recovery path', render: (r) => r.alternatives.length
            ? r.alternatives.map((a) => `${shorten(a.vendor, 26)} (${fmtPct(a.late_rate, 0)} late)`).join(', ')
            : <span className="text-serious">No active alternative.{r.candidates_to_qualify.length ? ` Qualify: ${r.candidates_to_qualify.map((c) => shorten(c.vendor, 22)).join(', ')}` : ''}</span> },
        ]}
        rows={rc.paths} />
      <p className="text-[12px] text-mute">{rc.assumption}</p>
    </div>
  )
}

function Stress({ theta }) {
  const [stress, setStress] = useState(1)
  const [mc, setMc] = useState(null)
  const [busy, setBusy] = useState(false)
  const run = useCallback(() => {
    setBusy(true)
    post('/simulate/monte-carlo', { trials: 800, stress, theta }).then(setMc).finally(() => setBusy(false))
  }, [stress, theta])
  useEffect(() => { run() }, [run])
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-6">
        <p className="max-w-xl text-[13px] text-ink2">
          Instead of choosing one failure, fail many nodes at random. Each site, vendor and channel fails with a probability scaled from its late rate and the model's risk score, then the cascade runs. 800 scenarios show how bad a bad year can get.
        </p>
        <Field label={`Stress level: ${stress.toFixed(1)}×`} hint="Multiplier on every failure probability.">
          <input type="range" min="0.5" max="4" step="0.5" value={stress} onChange={(e) => setStress(Number(e.target.value))} aria-label="Stress level" />
        </Field>
      </div>
      {mc && (
        <div className={`grid gap-4 xl:grid-cols-[1.2fr_1fr] ${busy ? 'opacity-60' : ''}`}>
          <div>
            <div className="mb-2 grid grid-cols-2 gap-px overflow-hidden rounded border border-line bg-line sm:grid-cols-4">
              <Cell k="Expected loss" v={fmtPct(mc.mean_loss_pct)} sub={fmtUsd(mc.expected_loss_value)} />
              <Cell k="Bad year (95th pct)" v={fmtPct(mc.p95_loss_pct)} />
              <Cell k="Chance of over 10% loss" v={fmtPct(mc.prob_over_10pct, 0)} />
              <Cell k="Chance of over 25% loss" v={fmtPct(mc.prob_over_25pct, 0)} />
            </div>
            <Plot label="Distribution of disruption across scenarios" height={250}
              data={[{ type: 'bar', x: mc.histogram.bins.slice(0, -1).map((b, i) => (b + mc.histogram.bins[i + 1]) / 2), y: mc.histogram.counts.map((c) => c / mc.trials),
                marker: { color: C.blue }, hovertemplate: '%{x:.1f}% of value lost<br>%{y:.1%} of scenarios<extra></extra>' }]}
              layout={{ bargap: 0.08, margin: { l: 52, r: 8, t: 6, b: 44 }, xaxis: { title: { text: 'Share of shipment value disrupted (%)' } }, yaxis: { tickformat: '.0%', title: { text: 'Scenarios' } } }} />
          </div>
          <div>
            <h3 className="mb-1 text-[13px] font-semibold">Where the expected loss comes from</h3>
            <Plot label="Top contributors to expected loss" height={300}
              data={[{ type: 'bar', orientation: 'h', y: mc.top_contributors.map((c) => shorten(c.label, 28)).reverse(), x: mc.top_contributors.map((c) => c.expected_loss).reverse(),
                customdata: mc.top_contributors.map((c) => [c.p_fail, c.impact_pct]).reverse(), marker: { color: C.serious },
                hovertemplate: '%{y}<br>Expected loss %{x:$,.0f}<br>Fails in %{customdata[0]:.1%} of scenarios; each failure costs %{customdata[1]:.0%} of value<extra></extra>' }]}
              layout={{ margin: { l: 170, r: 8, t: 4, b: 40 }, xaxis: { tickprefix: '$', tickformat: '~s' } }} />
          </div>
        </div>
      )}
    </div>
  )
}
