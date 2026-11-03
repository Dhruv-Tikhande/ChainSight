import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, CheckCircle2, Download, OctagonAlert, Upload } from 'lucide-react'
import Plot from '../components/Plot'
import { Async, Button, DataTable, Field, PageHeader, Panel, Select, TextInput } from '../components/ui'
import { post, upload, useGet } from '../lib/api'
import { downloadText, fmtInt, fmtPct, shorten } from '../lib/format'
import { C } from '../lib/theme'

const INITIAL = {
  fulfill_via: 'Direct Drop', vendor: 'Aurobindo Pharma Limited', site: 'Aurobindo Unit III, India', country: 'Nigeria',
  shipment_mode: 'Air', product_group: 'ARV', inco_term: 'EXW', quantity: 20000, value: 50000, weight_kg: 1500,
  scheduled_date: '2015-06-15', lead_time_days: 60,
}

export default function Predictor() {
  const opts = useGet('/options')
  return (
    <div className="fade-in space-y-4">
      <PageHeader title="Risk predictor">
        Describe a shipment before it leaves and get a delay-risk score, the reasons behind it, and cheaper-risk alternatives.
      </PageHeader>
      <Async state={opts}>{(o) => <Body o={o} />}</Async>
    </div>
  )
}

function Body({ o }) {
  const [f, setF] = useState(INITIAL)
  const [res, setRes] = useState(null)
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  const rdc = f.fulfill_via === 'From RDC'
  const set = (k) => (v) => setF((s) => ({ ...s, [k]: v }))

  const vendors = useMemo(() => (rdc ? ['SCMS from RDC'] : o.vendors.filter((v) => v !== 'SCMS from RDC' && o.vendor_fulfill[v]?.includes('Direct Drop'))), [rdc, o])
  const sites = o.vendor_sites[f.vendor] || o.sites

  const changeFulfil = (v) => setF((s) => {
    const list = v === 'From RDC' ? ['SCMS from RDC'] : o.vendors.filter((x) => x !== 'SCMS from RDC' && o.vendor_fulfill[x]?.includes('Direct Drop'))
    const vendor = list.includes(s.vendor) ? s.vendor : list[0]
    return { ...s, fulfill_via: v, vendor, site: (o.vendor_sites[vendor] || [])[0] || s.site, inco_term: v === 'From RDC' ? 'N/A - From RDC' : 'EXW' }
  })
  const changeVendor = (v) => setF((s) => ({ ...s, vendor: v, site: (o.vendor_sites[v] || [])[0] || s.site }))
  const changeProduct = (v) => setF((s) => ({ ...s, product_group: v, quantity: Math.round(o.median_quantity[v] || s.quantity), value: Math.round(o.median_value[v] || s.value) }))

  const valid = Number(f.quantity) > 0 && Number(f.value) >= 0 && f.scheduled_date

  useEffect(() => {
    if (!valid) return undefined
    const ctrl = new AbortController()
    const t = setTimeout(() => {
      setBusy(true)
      const body = { ...f, quantity: Number(f.quantity), value: Number(f.value), weight_kg: f.weight_kg === '' ? null : Number(f.weight_kg), lead_time_days: f.lead_time_days === '' ? null : Number(f.lead_time_days) }
      post('/predict', body, ctrl.signal).then((r) => { setRes(r); setErr(null) })
        .catch((e) => { if (e.name !== 'AbortError') setErr(e) }).finally(() => setBusy(false))
    }, 350)
    return () => { clearTimeout(t); ctrl.abort() }
  }, [f, valid])

  return (
    <>
      <div className="grid gap-4 xl:grid-cols-[400px_1fr]">
        <Panel title="Shipment details" note="Results update as you type.">
          <div className="grid grid-cols-2 gap-x-3 gap-y-3">
            <div className="col-span-2"><Field label="Fulfil via"><Select value={f.fulfill_via} onChange={changeFulfil} options={o.fulfill_via} /></Field></div>
            <div className="col-span-2"><Field label="Vendor" hint={rdc ? 'Shipments from the regional distribution centre always use this vendor.' : undefined}><Select value={f.vendor} onChange={changeVendor} options={vendors} disabled={rdc} /></Field></div>
            <div className="col-span-2"><Field label="Manufacturing site"><Select value={f.site} onChange={set('site')} options={sites} /></Field></div>
            <div className="col-span-2"><Field label="Destination country"><Select value={f.country} onChange={set('country')} options={o.countries} /></Field></div>
            <Field label="Shipment mode"><Select value={f.shipment_mode} onChange={set('shipment_mode')} options={o.shipment_modes} /></Field>
            <Field label="Product group"><Select value={f.product_group} onChange={changeProduct} options={o.product_groups} /></Field>
            <Field label="Incoterm"><Select value={f.inco_term} onChange={set('inco_term')} options={rdc ? ['N/A - From RDC'] : o.inco_terms} disabled={rdc} /></Field>
            <Field label="Scheduled delivery"><TextInput type="date" value={f.scheduled_date} onChange={(e) => set('scheduled_date')(e.target.value)} /></Field>
            <Field label="Quantity"><TextInput type="number" min="1" value={f.quantity} onChange={(e) => set('quantity')(e.target.value)} /></Field>
            <Field label="Order value (USD)"><TextInput type="number" min="0" value={f.value} onChange={(e) => set('value')(e.target.value)} /></Field>
            <Field label="Weight (kg)" hint="Optional"><TextInput type="number" min="0" value={f.weight_kg ?? ''} onChange={(e) => set('weight_kg')(e.target.value)} /></Field>
            <Field label="Lead time (days)" hint="PO to delivery, optional"><TextInput type="number" min="0" value={f.lead_time_days ?? ''} onChange={(e) => set('lead_time_days')(e.target.value)} /></Field>
          </div>
        </Panel>

        <div className={`space-y-4 ${busy ? 'opacity-70' : ''}`} aria-live="polite">
          {err && <div role="alert" className="rounded border border-crit/30 bg-crit-soft p-3 text-crit">{String(err.message)}</div>}
          {res ? <Result res={res} /> : <Panel><p className="text-mute">Scoring…</p></Panel>}
        </div>
      </div>
      <Batch />
    </>
  )
}

const BAND = {
  Low: { color: '#0ca30c', icon: CheckCircle2, text: 'text-good', bg: 'bg-good-soft' },
  Medium: { color: '#eda100', icon: AlertTriangle, text: 'text-serious', bg: 'bg-serious-soft' },
  High: { color: '#d03b3b', icon: OctagonAlert, text: 'text-crit', bg: 'bg-crit-soft' },
}

function Gauge({ score, threshold }) {
  const cx = 130, cy = 112, r = 98
  const pt = (v, rr = r) => { const a = Math.PI * (1 - v); return [cx + rr * Math.cos(a), cy - rr * Math.sin(a)] }
  const arc = (a, b) => { const [x1, y1] = pt(a), [x2, y2] = pt(b); return `M${x1} ${y1} A${r} ${r} 0 0 1 ${x2} ${y2}` }
  const lo = 0.6 * threshold
  const [nx, ny] = pt(Math.min(score, 1), r - 16)
  return (
    <svg viewBox="0 0 260 176" className="w-full max-w-[300px]" role="img" aria-label={`Risk score ${Math.round(score * 100)} out of 100`}>
      <path d={arc(0, lo - 0.004)} stroke={BAND.Low.color} strokeWidth="16" fill="none" />
      <path d={arc(lo + 0.004, threshold - 0.004)} stroke={BAND.Medium.color} strokeWidth="16" fill="none" />
      <path d={arc(threshold + 0.004, 1)} stroke={BAND.High.color} strokeWidth="16" fill="none" />
      <line x1={cx} y1={cy} x2={nx} y2={ny} stroke="#14212c" strokeWidth="3" strokeLinecap="round" />
      <circle cx={cx} cy={cy} r="6" fill="#14212c" />
      <text x="22" y="130" fontSize="11" fill={C.mute}>0</text>
      <text x="226" y="130" fontSize="11" fill={C.mute}>100</text>
      <text x={cx} y="160" textAnchor="middle" fontSize="36" fontWeight="800" fill="#14212c">{Math.round(score * 100)}</text>
      <text x={cx} y="174" textAnchor="middle" fontSize="11" fill={C.mute}>delay-risk score</text>
    </svg>
  )
}

function Result({ res }) {
  const b = BAND[res.band]
  const Icon = b.icon
  const reasons = res.reasons.slice(0, 7).slice().reverse()
  const tr = res.track_record
  return (
    <>
      <Panel>
        <div className="grid items-center gap-4 md:grid-cols-[300px_1fr]">
          <div className="text-center">
            <Gauge score={res.score} threshold={res.threshold} />
          </div>
          <div>
            <div className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-[14px] font-bold ${b.bg} ${b.text}`}><Icon size={16} />{res.band} risk</div>
            <p className="mt-2 text-[14px] text-ink2">
              {res.observed_late_rate != null ? <>On later, unseen shipments the model scored this way, <b className="text-ink">{fmtPct(res.observed_late_rate, 0)}</b> were actually late (network average: 12%).</> : null}
              {res.flag_late ? ' This shipment is flagged for expediting or tighter tracking.' : ' No action flagged.'}
            </p>
            <p className="mt-2 text-[12.5px] text-mute">
              The score ranks shipments by risk; it is not a probability. Bands are calibrated on held-out future data. Model: {res.model}.
            </p>
            {res.warnings.length > 0 && <p className="mt-2 text-[12.5px] text-serious">{res.warnings.join('; ')}.</p>}
          </div>
        </div>
      </Panel>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="What is driving this score" note="Points of score added (red) or removed (blue) versus a typical shipment.">
          <Plot label="Drivers of the risk score" height={290}
            data={[{ type: 'bar', orientation: 'h', y: reasons.map((r) => r.factor), x: reasons.map((r) => r.effect * 100),
              marker: { color: reasons.map((r) => (r.effect > 0 ? C.crit : C.blue)) },
              hovertemplate: '%{y}<br>%{x:+.1f} points<extra></extra>' }]}
            layout={{ margin: { l: 170, r: 12, t: 4, b: 40 }, xaxis: { zeroline: true, zerolinecolor: C.ink2, title: { text: 'Change in score (points)' } } }} />
        </Panel>

        <div className="space-y-4">
          <Panel title="What if you changed the channel?" note="Same shipment, different route, ranked by score.">
            {res.what_if.length ? (
              <DataTable maxHeight={200} columns={[
                { key: 'change', label: 'Option' },
                { key: 'score', label: 'Score', align: 'right', render: (r) => Math.round(r.score * 100) },
                { key: 'delta', label: 'vs now', align: 'right', render: (r) => <span className={r.delta < 0 ? 'font-semibold text-good' : 'text-crit'}>{r.delta > 0 ? '+' : ''}{(r.delta * 100).toFixed(0)}</span> },
              ]} rows={res.what_if} />
            ) : <p className="text-mute">No alternatives for this route.</p>}
          </Panel>
          <Panel title="Track record behind the score" note="Past late rates, counting only deliveries completed before the schedule date.">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-[13px]">
              {[['Vendor', tr.vendor_rate, `${fmtInt(tr.vendor_shipments)} shipments`], ['Vendor + country lane', tr.lane_rate, `${fmtInt(tr.lane_shipments)} shipments`], ['Destination country', tr.country_rate], ['Manufacturing site', tr.site_rate], ['Channel', tr.channel_rate]].map(([k, v, s]) => (
                <div key={k}><dt className="text-[12px] text-mute">{k}</dt><dd className="font-semibold">{fmtPct(v)} late {s && <span className="font-normal text-mute">· {s}</span>}</dd></div>
              ))}
            </dl>
          </Panel>
        </div>
      </div>
    </>
  )
}

function Batch() {
  const [out, setOut] = useState(null)
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  const onFile = (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    setBusy(true); setErr(null)
    upload('/predict/batch', file).then(setOut).catch(setErr).finally(() => setBusy(false))
  }
  const csv = () => {
    const cols = Object.keys(out.rows[0])
    downloadText('chainsight_scored.csv', [cols.join(','), ...out.rows.map((r) => cols.map((c) => JSON.stringify(r[c] ?? '')).join(','))].join('\n'), 'text/csv')
  }
  return (
    <Panel title="Score many shipments at once" note="Upload a CSV with the same columns as the template. Up to 5,000 rows.">
      <div className="flex flex-wrap items-center gap-3">
        <a href="/api/predict/template" className="inline-flex items-center gap-1.5 rounded border border-line px-3 py-1.5 text-[13.5px] font-semibold text-ink2 hover:bg-canvas"><Download size={14} /> Download template</a>
        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded bg-accent px-3 py-1.5 text-[13.5px] font-semibold text-white hover:bg-[#1d5aa3]">
          <Upload size={14} /> {busy ? 'Scoring…' : 'Upload CSV'}
          <input type="file" accept=".csv,text/csv" className="sr-only" onChange={onFile} />
        </label>
        {out && <Button variant="ghost" onClick={csv}><Download size={14} /> Download scored rows</Button>}
      </div>
      {err && <p role="alert" className="mt-3 text-[13px] text-crit">{String(err.message)}</p>}
      {out && (
        <div className="mt-4 space-y-3">
          <p className="text-[13px] text-ink2">
            Scored <b>{fmtInt(out.total)}</b> shipments: {['High', 'Medium', 'Low'].map((k) => `${out.summary[k] || 0} ${k.toLowerCase()}`).join(', ')}. {fmtInt(out.flagged)} flagged for action.
          </p>
          <DataTable maxHeight={320}
            columns={[
              { key: 'country', label: 'Country' }, { key: 'vendor', label: 'Vendor', render: (r) => shorten(r.vendor, 30) },
              { key: 'shipment_mode', label: 'Mode' }, { key: 'value', label: 'Value', align: 'right', render: (r) => fmtInt(r.value) },
              { key: 'risk_score', label: 'Score', align: 'right', render: (r) => Math.round(r.risk_score * 100) },
              { key: 'risk_band', label: 'Band', render: (r) => <span className={`font-semibold ${BAND[r.risk_band].text}`}>{r.risk_band}</span> },
            ]} rows={out.rows.slice(0, 200)} />
        </div>
      )}
    </Panel>
  )
}
