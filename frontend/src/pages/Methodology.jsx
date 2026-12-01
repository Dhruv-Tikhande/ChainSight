import { Async, PageHeader, Panel } from '../components/ui'
import { useGet } from '../lib/api'
import { fmtInt, fmtPct } from '../lib/format'
import { TIERS } from '../lib/theme'


const FAQS = [
  [
    'What is ChainSight and what does it do?',
    'ChainSight is a supply-chain risk intelligence platform that combines machine learning and network graph analytics. It identifies shipments at risk of delay, visualizes supplier relationships, simulates cascading disruptions, and helps explore alternative recovery options.'
  ],
  [
    'What supply-chain problems does ChainSight address?',
    'Traditional shipment risk models often focus on individual shipments. ChainSight goes further by connecting shipments through a supply-chain network and showing how a disruption at one node can affect downstream suppliers, fulfilment channels, and destination countries.'
  ],
  [
    'What dataset powers the platform?',
    'ChainSight uses the USAID SCMS Delivery History dataset. It contains shipment records involving vendors, manufacturing sites, fulfilment routes, destination countries, scheduled delivery dates, and actual delivery dates.'
  ],
  [
    'How does ChainSight identify at-risk shipments?',
    'The platform uses a machine learning classification model to estimate the probability of a shipment being late. It considers features such as vendor, manufacturing site, geography, product, shipment mode, order value, weight, lead time, and calendar information.'
  ],
  [
    'How does the machine learning model work?',
    'Shipment records are cleaned and transformed into predictive features. Multiple classification models are evaluated using a chronological training, validation, and testing split. The final model is selected using validation ROC-AUC, while the test set is kept separate for final evaluation.'
  ],
  [
    'How is the supply-chain network visualized?',
    'The network is represented using four connected tiers: manufacturing site, vendor, fulfilment channel, and destination country. Each shipment contributes its order value to the corresponding network links, helping visualize the flow of goods and identify important nodes.'
  ],
  [
    'How does the cascading failure simulation work?',
    'A user selects a node to simulate its failure. The system then checks downstream nodes and marks a node as failed when it loses at least the configured percentage of its inbound order value due to previously failed nodes. The process continues until no additional nodes fail.'
  ],
  [
    'How does ChainSight measure disruption impact?',
    'The platform evaluates the order value affected by a simulated failure. It distinguishes direct losses caused by the initially failed node from additional cascading losses caused by downstream failures.'
  ],
  [
    'How does the platform identify alternative suppliers?',
    'For affected country and product lanes, ChainSight searches for vendors with an unaffected supply path that already serve the same lane. These vendors are considered potential recovery candidates, with their assumed additional capacity controlled by a configurable surge percentage.'
  ],
  [
    'Which graph algorithms are used?',
    'ChainSight uses Betweenness Centrality to identify bridge nodes, PageRank to identify influential nodes, Louvain Community Detection to discover network communities, and Articulation Point Detection to identify single points of failure.'
  ],
  [
    'How reliable are the predictions and simulations?',
    'Prediction reliability is evaluated using metrics such as precision, recall, F1-score, PR-AUC, and ROC-AUC. The simulation is based on configurable assumptions rather than observed historical node failures, so its results should be interpreted as scenario analysis rather than guaranteed forecasts.'
  ],
  [
    'What are the current limitations of ChainSight?',
    'The dataset does not contain ground-truth records of actual node failures or detailed supplier capacities. Shipment lateness is therefore used as a proxy for disruption. The network also simplifies real-world supply chains, and predictive performance may vary across different time periods.'
  ]
]


export default function Methodology() {
  const m = useGet('/methodology')
  return (
    <div className="fade-in space-y-4">
      <PageHeader title="Methodology"> Explore how ChainSight processes supply-chain data, generates risk predictions, analyzes network dependencies, and simulates disruptions. </PageHeader>
      <Async state={m}>{(d) => <Body d={d} />}</Async>
    </div>
  )
}

function Body({ d }) {
  const q = d.quality
  const g = d.graph
  return (
    <>
      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title="1. Data and cleaning">
          <ul className="list-disc space-y-1.5 pl-5 text-[13.5px] text-ink2">
            <li><b className="text-ink">Source:</b> USAID SCMS Delivery History, {fmtInt(q.rows_raw)} order lines, {q.date_min} to {q.date_max}, {q.countries} countries, {q.vendors} vendors, {q.sites} manufacturing sites.</li>
            <li>Removed {q.duplicates_removed} exact duplicate rows; {fmtInt(q.rows_clean)} remain.</li>
            <li>Parsed three date formats; {fmtInt(q.po_date_missing)} PO dates are not captured, so lead time is missing for those rows and flagged.</li>
            <li>Weight ({fmtInt(q.text_placeholders_to_nan.weight_kg)} rows) and freight ({fmtInt(q.text_placeholders_to_nan.freight_usd)} rows) contain text such as "See DN-xxxx"; converted to missing, never guessed.</li>
            <li>{q.shipment_mode_missing} rows have no shipment mode and are labelled "Unknown". {q.value_outliers_flagged} extreme order values are flagged, not dropped, because large orders are real.</li>
          </ul>
        </Panel>
        <Panel title="2. The label and the leakage rule">
          <ul className="list-disc space-y-1.5 pl-5 text-[13.5px] text-ink2">
            <li><b className="text-ink">Late</b> = delivered after the scheduled date. {fmtPct(q.late_rate)} of shipments are late; {fmtPct(q.early_share, 0)} arrive early and {fmtPct(q.on_time_exact_share, 0)} exactly on the date.</li>
            <li>Only information known at ordering is used: geography, vendor, site, channel, incoterm, product, size, price, weight, lead time and calendar.</li>
            <li>Vendor, site, country, channel and vendor-country lane track records count only deliveries completed before the shipment's scheduled date, shrunk toward a 10% prior so small samples do not mislead.</li>
            <li>Split by time: first 70% train, next 15% validate (pick model and threshold), last 15% test ({d.split.test_start} onward).</li>
          </ul>
        </Panel>
      </div>

      <Panel title="3. The supply-chain graph">
        <div className="grid items-center gap-4 lg:grid-cols-[1fr_1fr]">
          <svg viewBox="0 0 520 150" className="w-full" role="img" aria-label="Four-tier graph: site, vendor, channel, country">
            {TIERS.map((t, i) => {
              const x = 60 + i * 133
              return (
                <g key={t.key}>
                  {i < 3 && <line x1={x + 18} y1="62" x2={x + 115} y2="62" stroke="#9aabb9" strokeWidth="2" />}
                  {i === 0 && <rect x={x - 16} y="46" width="32" height="32" rx="6" fill={t.color} />}
                  {i === 1 && <circle cx={x} cy="62" r="17" fill={t.color} />}
                  {i === 2 && <polygon points={`${x - 18},62 ${x - 9},46 ${x + 9},46 ${x + 18},62 ${x + 9},78 ${x - 9},78`} fill={t.color} />}
                  {i === 3 && <polygon points={`${x},44 ${x + 19},62 ${x},80 ${x - 19},62`} fill={t.color} />}
                  <text x={x} y="108" textAnchor="middle" fontSize="12.5" fontWeight="600" fill="#14212c">{t.short}</text>
                  <text x={x} y="124" textAnchor="middle" fontSize="11" fill="#5b6b78">{g.tier_counts[t.key]} nodes</text>
                </g>
              )
            })}
          </svg>
          <ul className="list-disc space-y-1.5 pl-5 text-[13.5px] text-ink2">
            <li>{g.nodes} nodes and {g.edges} directed links; every shipment adds its order value along site → vendor → channel → country.</li>
            <li>The channel tier is fulfil-via (direct drop or regional distribution centre) combined with shipment mode, so a channel failure means, for example, "air freight from the RDC is unavailable".</li>
            <li>{g.communities} communities found by Louvain (modularity {g.modularity.toFixed(2)}); {g.articulation_points} articulation points are single points of failure.</li>
          </ul>
        </div>
      </Panel>

      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title="4. Cascade model">
          <ul className="list-disc space-y-1.5 pl-5 text-[13.5px] text-ink2">
            <li><b className="text-ink">Rule:</b> a node fails when it loses at least θ = {fmtPct(d.cascade.theta, 0)} of its inbound value to failed nodes. Repeat until stable.</li>
            <li><b className="text-ink">Impact:</b> every shipment whose path touches a failed node is lost. Direct loss goes through the chosen node; cascade loss is the extra value that fails with starved downstream nodes.</li>
            <li><b className="text-ink">Recovery:</b> surviving vendors on the same country and product lane absorb up to {fmtPct(d.cascade.surge, 0)} of their current volume.</li>
            <li><b className="text-ink">Stress test:</b> node failure probability = {d.cascade.base_failure_scale} × risk × stress multiplier, where risk blends historical late rate and model score; 800 random scenarios.</li>
          </ul>
        </Panel>
        <Panel title="5. Limits you should state out loud">
          <ul className="list-disc space-y-1.5 pl-5 text-[13.5px] text-ink2">
            <li>There is no ground-truth record of node failures. Lateness is a proxy, and the cascade is a model with explicit, adjustable assumptions.</li>
            <li>Delivered-on-the-scheduled-date is recorded for most shipments, so the late class is small ({fmtPct(q.late_rate, 0)}) and the model's precision is modest.</li>
            <li>Predictive performance varies across periods; scores are for triage and should be re-validated on new data.</li>
            <li>Node risk used by the stress test partly uses scores on training rows (in-sample), so treat the stress test as illustrative, not a forecast.</li>
            <li>Channel and country nodes are coarse; real networks have capacities, inventories and lead times that this dataset lacks.</li>
          </ul>
        </Panel>
      </div>

      <Panel title="Frequently Asked Questions" note="Learn more about ChainSight, its technology, and methodology.">
        <div className="divide-y divide-line">
          {FAQS.map(([qn, a]) => (
            <details key={qn} className="group py-2.5">
              <summary className="cursor-pointer list-none text-[14px] font-semibold text-ink marker:hidden"><span className="mr-2 inline-block text-accent transition-transform group-open:rotate-90">▸</span>{qn}</summary>
              <p className="mt-1.5 max-w-[78ch] pl-5 text-[13.5px] text-ink2">{a}</p>
            </details>
          ))}
        </div>
      </Panel>
    </>
  )
}
