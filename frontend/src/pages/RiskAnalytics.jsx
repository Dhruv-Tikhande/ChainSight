import { useMemo, useState } from 'react'
import { Async, Field, PageHeader, Panel, Segmented, Select } from '../components/ui'
import Plot from '../components/Plot'
import { useGet, qs } from '../lib/api'
import { fmtInt, fmtPct, shorten } from '../lib/format'
import { C, DIV, SEQ } from '../lib/theme'

const DIMS = [
  { value: 'vendor', label: 'Vendor' }, { value: 'country', label: 'Country' },
  { value: 'mode', label: 'Shipment mode' }, { value: 'channel', label: 'Channel' },
  { value: 'product_group', label: 'Product group' }, { value: 'incoterm', label: 'Incoterm' },
  { value: 'site', label: 'Manufacturing site' }, { value: 'year', label: 'Year' },
]
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export default function RiskAnalytics() {
  const opts = useGet('/options')
  const [dim, setDim] = useState('vendor')
  const [minN, setMinN] = useState(100)
  const [pg, setPg] = useState('')
  const [mode, setMode] = useState('')
  const [hmRows, setHmRows] = useState('vendor')
  const [hmCols, setHmCols] = useState('country')

  const by = useGet(`/analytics/delay-by/${dim}${qs({ min_n: minN, top: 20, product_group: pg, mode })}`)
  const hm = useGet(`/analytics/heatmap${qs({ rows: hmRows, cols: hmCols, product_group: pg, mode })}`)
  const dist = useGet('/analytics/distribution' + qs({ product_group: pg, mode }))
  const corr = useGet('/analytics/correlation')
  const seas = useGet('/analytics/seasonality')

  return (
    <div className="fade-in space-y-4">
      <PageHeader title="Risk analytics">
        Which suppliers, routes and periods carry the most delivery risk, and how late is late.
      </PageHeader>

      <div className="flex flex-wrap items-end gap-3 rounded-[5px] border border-line bg-panel p-3">
        <div className="w-44"><Field label="Product group"><Select value={pg} onChange={setPg} placeholder="All products" options={opts.data?.product_groups || []} /></Field></div>
        <div className="w-40"><Field label="Shipment mode"><Select value={mode} onChange={setMode} placeholder="All modes" options={opts.data?.shipment_modes || []} /></Field></div>
        <p className="pb-1.5 text-[12.5px] text-mute">Filters apply to every chart below except the correlation matrix and seasonality.</p>
      </div>

      <Panel title="Late rate by group" note="Ranked from least to most reliable. Small groups are hidden because their rates are noisy."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-44"><Select aria-label="Group by" value={dim} onChange={setDim} options={DIMS} /></div>
            <div className="w-36"><Select aria-label="Minimum shipments" value={String(minN)} onChange={(v) => setMinN(Number(v))}
              options={[{ value: '30', label: '30+ shipments' }, { value: '100', label: '100+ shipments' }, { value: '300', label: '300+ shipments' }]} /></div>
          </div>}
        table={by.data && { columns: [{ key: 'name', label: 'Group' }, { key: 'r', label: 'Late rate', align: 'right' }, { key: 'n', label: 'Shipments', align: 'right' }, { key: 'd', label: 'Avg delay (days)', align: 'right' }],
          rows: by.data.map((r) => ({ name: r.name, r: fmtPct(r.late_rate), n: fmtInt(r.shipments), d: r.avg_delay.toFixed(1) })) }}>
        <Async state={by}>{(rows) => {
          const r = rows.slice().reverse()
          return rows.length === 0 ? <p className="text-mute">No groups with that many shipments.</p> : (
            <Plot label="Late rate by group" height={Math.max(260, rows.length * 26 + 50)}
              data={[{ type: 'bar', orientation: 'h', y: r.map((x) => shorten(x.name, 34)), x: r.map((x) => x.late_rate),
                customdata: r.map((x) => [x.name, x.shipments, x.avg_delay]), marker: { color: C.blue },
                text: r.map((x) => `${fmtPct(x.late_rate, 0)}  (n=${fmtInt(x.shipments)})`), textposition: 'outside', cliponaxis: false,
                textfont: { color: C.ink2, size: 11.5 },
                hovertemplate: '%{customdata[0]}<br>Late rate %{x:.1%}<br>%{customdata[1]:,} shipments<br>Mean delay %{customdata[2]:.1f} days<extra></extra>' }]}
              layout={{ margin: { l: 200, r: 90, t: 4, b: 34 }, xaxis: { tickformat: '.0%', rangemode: 'tozero' } }} />
          )
        }}</Async>
      </Panel>

      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title="Risk heatmap" note="Late rate where at least 5 shipments exist; blank cells have too little data."
          actions={
            <div className="flex items-center gap-2">
              <Segmented label="Rows" value={hmRows} onChange={setHmRows} options={[{ value: 'vendor', label: 'Vendor' }, { value: 'site', label: 'Site' }, { value: 'channel', label: 'Channel' }]} />
              <span className="text-[12px] text-mute">by</span>
              <Segmented label="Columns" value={hmCols} onChange={setHmCols} options={[{ value: 'country', label: 'Country' }, { value: 'product_group', label: 'Product' }, { value: 'year', label: 'Year' }]} />
            </div>}>
          <Async state={hm}>{(h) => (
            <Plot label="Late rate heatmap" height={420}
              data={[{ type: 'heatmap', x: h.cols.map(String), y: h.rows.map((r) => shorten(r, 28)), z: h.z, customdata: h.n, colorscale: SEQ, zmin: 0, zmax: 0.5, xgap: 2, ygap: 2,
                colorbar: { tickformat: '.0%', thickness: 10, len: 0.8 }, hoverongaps: false,
                hovertemplate: '%{y}<br>%{x}<br>Late rate %{z:.1%}<br>%{customdata:,} shipments<extra></extra>' }]}
              layout={{ margin: { l: 190, r: 10, t: 4, b: 90 }, xaxis: { tickangle: -40, automargin: true }, yaxis: { autorange: 'reversed' } }} />
          )}</Async>
        </Panel>

        <Panel title="How late is late?" note="Days between scheduled and actual delivery. Red bars are late shipments.">
          <Async state={dist}>{(d) => {
            const x = d.delay_hist.x
            const early = x.map((v) => v <= 0)
            return (
              <>
                <Plot label="Delay distribution" height={250}
                  data={[
                    { type: 'bar', name: 'On time or early', x: x.filter((_, i) => early[i]), y: d.delay_hist.y.filter((_, i) => early[i]), marker: { color: C.blue250 }, hovertemplate: '%{x:.0f} days<br>%{y:,} shipments<extra>On time or early</extra>' },
                    { type: 'bar', name: 'Late', x: x.filter((_, i) => !early[i]), y: d.delay_hist.y.filter((_, i) => !early[i]), marker: { color: C.crit }, hovertemplate: '+%{x:.0f} days<br>%{y:,} shipments<extra>Late</extra>' },
                  ]}
                  layout={{ barmode: 'overlay', bargap: 0.1, xaxis: { title: { text: 'Delivery vs schedule (days, clipped at ±60)' } }, yaxis: { type: 'log', title: { text: 'Shipments (log)' } }, margin: { l: 56, r: 8, t: 28, b: 48 } }} />
                <p className="mt-2 text-[12.5px] text-ink2">
                  {fmtPct(d.stats.early, 0)} arrive early, {fmtPct(d.stats.on_time, 0)} exactly on the date and {fmtPct(d.stats.late, 0)} late. Of the late shipments:
                </p>
                <div className="mt-2 flex h-6 overflow-hidden rounded-sm">
                  {(() => {
                    const tot = d.severity.reduce((a, s) => a + s.shipments, 0) || 1
                    const shades = ['#f3c5c5', '#e69595', '#d96666', '#d03b3b', '#8f2323']
                    return d.severity.map((s, i) => (
                      <div key={s.bucket} title={`${s.bucket} days late: ${fmtInt(s.shipments)} shipments`}
                        style={{ width: `${(100 * s.shipments) / tot}%`, background: shades[i], marginRight: 2 }} />
                    ))
                  })()}
                </div>
                <div className="mt-1 flex flex-wrap gap-x-4 text-[12px] text-mute">
                  {d.severity.map((s) => <span key={s.bucket}>{s.bucket} days: {fmtInt(s.shipments)}</span>)}
                </div>
              </>
            )
          }}</Async>
        </Panel>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title="Seasonality" note="Late rate by scheduled month and year (cells with fewer than 10 shipments hidden)">
          <Async state={seas}>{(s) => (
            <Plot label="Seasonality heatmap" height={330}
              data={[{ type: 'heatmap', x: MONTHS, y: s.years.map(String), z: s.z, colorscale: SEQ, zmin: 0, zmax: 0.5, xgap: 2, ygap: 2, hoverongaps: false,
                colorbar: { tickformat: '.0%', thickness: 10, len: 0.8 }, hovertemplate: '%{y} %{x}<br>Late rate %{z:.1%}<extra></extra>' }]}
              layout={{ margin: { l: 44, r: 10, t: 4, b: 36 }, yaxis: { type: 'category', autorange: 'reversed' } }} />
          )}</Async>
        </Panel>

        <Panel title="What moves together" note="Spearman rank correlation. Blue = move in opposite directions, red = same direction.">
          <Async state={corr}>{(c) => (
            <Plot label="Correlation matrix" height={330}
              data={[{ type: 'heatmap', x: c.labels, y: c.labels, z: c.z, zmin: -1, zmax: 1, colorscale: DIV, xgap: 1, ygap: 1,
                colorbar: { thickness: 10, len: 0.8 }, hovertemplate: '%{y} vs %{x}<br>ρ = %{z:.2f}<extra></extra>' }]}
              layout={{ margin: { l: 130, r: 10, t: 4, b: 110 }, xaxis: { tickangle: -40 }, yaxis: { autorange: 'reversed' } }} />
          )}</Async>
        </Panel>
      </div>
    </div>
  )
}
