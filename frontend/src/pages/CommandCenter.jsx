import { useMemo, useState } from 'react'
import { Async, DataTable, KpiStrip, PageHeader, Panel, Select } from '../components/ui'
import Plot from '../components/Plot'
import { useGet, qs } from '../lib/api'
import { fmtInt, fmtPct, fmtUsd, shorten } from '../lib/format'
import { C, SEQ } from '../lib/theme'

export default function CommandCenter() {
  const opts = useGet('/options')
  const [f, setF] = useState({ country: '', product_group: '', mode: '', year_from: '', year_to: '' })
  const set = (k) => (v) => setF((s) => ({ ...s, [k]: v }))
  const dash = useGet('/dashboard' + qs(f))
  const years = opts.data ? Array.from({ length: opts.data.years[1] - opts.data.years[0] + 1 }, (_, i) => String(opts.data.years[0] + i)) : []

  return (
    <div className="fade-in">
      <PageHeader title="Command center">
        Where shipments run late, how risky the network looks right now, and what the model flags. All figures react to the filters.
      </PageHeader>

      <div className="mb-4 flex flex-wrap items-end gap-3 rounded-[5px] border border-line bg-panel p-3" role="search" aria-label="Filters">
        <div className="w-44"><Select aria-label="Country" value={f.country} onChange={set('country')} placeholder="All countries" options={opts.data?.countries || []} /></div>
        <div className="w-40"><Select aria-label="Product group" value={f.product_group} onChange={set('product_group')} placeholder="All products" options={opts.data?.product_groups || []} /></div>
        <div className="w-40"><Select aria-label="Shipment mode" value={f.mode} onChange={set('mode')} placeholder="All modes" options={opts.data?.shipment_modes || []} /></div>
        <div className="w-28"><Select aria-label="From year" value={f.year_from} onChange={set('year_from')} placeholder="From" options={years} /></div>
        <div className="w-28"><Select aria-label="To year" value={f.year_to} onChange={set('year_to')} placeholder="To" options={years} /></div>
        {Object.values(f).some(Boolean) && (
          <button type="button" className="text-[13px] font-medium text-accent hover:underline" onClick={() => setF({ country: '', product_group: '', mode: '', year_from: '', year_to: '' })}>Clear filters</button>
        )}
      </div>

      <Async state={dash}>{(d) => (d.empty ? <Panel>No shipments match these filters.</Panel> : <Body d={d} />)}</Async>
    </div>
  )
}

function Body({ d }) {
  const k = d.kpis
  const trend = useMemo(() => ({
    x: d.trend.map((t) => t.q),
    rate: d.trend.map((t) => t.late_rate),
    n: d.trend.map((t) => t.shipments),
  }), [d])

  const mapData = useMemo(() => [{
    type: 'choropleth', locationmode: 'ISO-3', locations: d.countries.map((c) => c.iso3),
    z: d.countries.map((c) => c.late_rate), text: d.countries.map((c) => c.country),
    customdata: d.countries.map((c) => [c.shipments, c.value]),
    colorscale: SEQ, zmin: 0, zmax: Math.max(0.4, ...d.countries.map((c) => c.late_rate)),
    marker: { line: { color: '#ffffff', width: 0.6 } },
    colorbar: { title: { text: 'Late rate', side: 'top' }, tickformat: '.0%', thickness: 10, len: 0.7, x: 0.98 },
    hovertemplate: '<b>%{text}</b><br>Late rate %{z:.1%}<br>%{customdata[0]:,} shipments<extra></extra>',
  }], [d])

  const mapLayout = useMemo(() => ({
    margin: { l: 0, r: 0, t: 0, b: 0 },
    geo: {
      scope: 'world', projection: { type: 'natural earth', scale: 1 }, showframe: false, showcoastlines: false,
      showland: true, landcolor: '#e9eef2', showcountries: true, countrycolor: '#ffffff', bgcolor: 'rgba(0,0,0,0)',
      lonaxis: { range: [-100, 125] }, lataxis: { range: [-38, 52] }, showocean: false,
    },
  }), [])

  const chan = d.channels.slice().sort((a, b) => b.late_rate - a.late_rate)
  const vend = d.vendors.slice().reverse()

  return (
    <div className="space-y-4">
      <KpiStrip items={[
        { label: 'Shipments', value: fmtInt(k.shipments), sub: `${k.countries} countries · ${k.vendors} vendors` },
        { label: 'Order value', value: fmtUsd(k.value) },
        { label: 'On-time rate', value: fmtPct(k.on_time_rate), sub: `${fmtPct(k.late_rate)} arrive late` },
        { label: 'Avg days late', value: k.avg_days_late.toFixed(1), sub: `90th percentile ${k.p90_days_late.toFixed(0)} days` },
        { label: 'Value shipped late', value: fmtUsd(k.late_value) },
        { label: 'Flagged high risk', value: fmtPct(k.high_risk_share_recent, 0), sub: 'last 12 months of data' },
      ]} />

      <div className="grid gap-4 xl:grid-cols-[1.15fr_1fr]">
        <Panel title="Late rate by quarter" note="Share of shipments delivered after the scheduled date; bars show volume."
          table={{ columns: [{ key: 'q', label: 'Quarter' }, { key: 'late', label: 'Late rate', align: 'right' }, { key: 'n', label: 'Shipments', align: 'right' }],
            rows: trend.x.map((q, i) => ({ q: q.slice(0, 7), late: fmtPct(trend.rate[i]), n: fmtInt(trend.n[i]) })) }}>
          <Plot label="Late rate by quarter" height={210}
            data={[{ type: 'scatter', mode: 'lines+markers', x: trend.x, y: trend.rate, line: { color: C.blue, width: 2 }, marker: { size: 6, color: C.blue, line: { color: '#fff', width: 1.5 } }, hovertemplate: '%{x|%b %Y}<br>Late rate %{y:.1%}<extra></extra>' }]}
            layout={{ margin: { l: 44, r: 8, t: 6, b: 24 }, yaxis: { tickformat: '.0%', rangemode: 'tozero' }, xaxis: { showticklabels: false } }} />
          <Plot label="Shipments by quarter" height={110}
            data={[{ type: 'bar', x: trend.x, y: trend.n, marker: { color: C.blue250 }, hovertemplate: '%{x|%b %Y}<br>%{y:,} shipments<extra></extra>' }]}
            layout={{ margin: { l: 44, r: 8, t: 4, b: 30 }, bargap: 0.25, yaxis: { nticks: 3 } }} />
        </Panel>

        <Panel title="Late rate by destination" note="Darker means later. Hover a country for volume." pad={false}>
          <div className="p-2"><Plot label="Map of late rate by country" height={330} data={mapData} layout={mapLayout} /></div>
        </Panel>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="Late rate by channel" note="Fulfilment route and shipment mode"
          table={{ columns: [{ key: 'channel', label: 'Channel' }, { key: 'rate', label: 'Late rate', align: 'right' }, { key: 'n', label: 'Shipments', align: 'right' }],
            rows: chan.map((c) => ({ channel: c.channel, rate: fmtPct(c.late_rate), n: fmtInt(c.shipments) })) }}>
          <Plot label="Late rate by channel" height={300}
            data={[{ type: 'bar', orientation: 'h', y: chan.map((c) => shorten(c.channel, 24)).reverse(), x: chan.map((c) => c.late_rate).reverse(),
              customdata: chan.map((c) => c.shipments).reverse(), marker: { color: C.blue }, hovertemplate: '%{y}<br>Late rate %{x:.1%}<br>%{customdata:,} shipments<extra></extra>' }]}
            layout={{ margin: { l: 130, r: 12, t: 4, b: 34 }, xaxis: { tickformat: '.0%' }, yaxis: { automargin: true } }} />
        </Panel>

        <Panel title="Least reliable vendors" note="At least 50 shipments"
          table={{ columns: [{ key: 'v', label: 'Vendor' }, { key: 'r', label: 'Late rate', align: 'right' }, { key: 'n', label: 'Shipments', align: 'right' }],
            rows: d.vendors.map((v) => ({ v: v.vendor, r: fmtPct(v.late_rate), n: fmtInt(v.shipments) })) }}>
          <Plot label="Least reliable vendors" height={300}
            data={[{ type: 'bar', orientation: 'h', y: vend.map((v) => shorten(v.vendor, 24)), x: vend.map((v) => v.late_rate),
              customdata: vend.map((v) => [v.vendor, v.shipments]), marker: { color: C.blue },
              hovertemplate: '%{customdata[0]}<br>Late rate %{x:.1%}<br>%{customdata[1]:,} shipments<extra></extra>' }]}
            layout={{ margin: { l: 150, r: 12, t: 4, b: 34 }, xaxis: { tickformat: '.0%' } }} />
        </Panel>

        <Panel title="Highest-value destinations" note="Top 25 by order value" pad={false}>
          <div className="p-2">
            <DataTable maxHeight={300}
              columns={[
                { key: 'country', label: 'Country' },
                { key: 'value', label: 'Value', align: 'right', render: (r) => fmtUsd(r.value) },
                { key: 'late_rate', label: 'Late', align: 'right', render: (r) => (
                  <span className="inline-flex items-center justify-end gap-1.5">
                    <span className="inline-block h-1.5 rounded-sm bg-blue" style={{ width: Math.max(2, r.late_rate * 90), background: C.blue }} />
                    {fmtPct(r.late_rate, 0)}
                  </span>) },
              ]}
              rows={d.countries.slice().sort((a, b) => b.value - a.value).slice(0, 25)} />
          </div>
        </Panel>
      </div>
    </div>
  )
}
