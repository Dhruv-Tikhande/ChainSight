import { Async, PageHeader, Panel } from '../components/ui'
import { useGet } from '../lib/api'
import { fmtInt, fmtPct } from '../lib/format'
import { TIERS } from '../lib/theme'

const VIVA = [
  ['What problem does this project solve?', 'Most supply-chain risk models output a disruption probability for one shipment or supplier, but do not show how a failure spreads through the network. ChainSight predicts which shipments are at risk and, separately, simulates what breaks downstream when a chosen node fails, with an interactive map of the effect.'],
  ['Why the USAID SCMS dataset and not DataCo?', 'DataCo is a table of customer orders with no supplier or multi-tier structure, so any graph is a star, and its late-risk label is derived from the same shipping days it is meant to predict. SCMS has real vendors, manufacturing sites, fulfilment routes and destination countries, plus scheduled and actual delivery dates, so both the graph and the label are meaningful.'],
  ['How is a "disruption" defined?', 'A shipment is late if its delivered date is after its scheduled delivery date. No public dataset records real node failures, so lateness is our measurable proxy for disruption, and the cascade is a documented model rather than observed history.'],
  ['What is data leakage and how did you avoid it?', 'Leakage is giving the model information from the future. We excluded delivered date, delay days and the freight invoice. Vendor and lane "track record" features count only deliveries that finished before the shipment\'s scheduled date and exclude the row itself. Splits are chronological.'],
  ['Why a time-based split instead of a random one?', 'Shipments from the same vendor and period are correlated, so a random split would let the model see neighbours of the test rows. Training on the past and testing on the future mimics real deployment and gives a more honest score.'],
  ['Only about 12% of shipments are late. How did you handle that?', 'Accuracy is misleading (always predicting on-time scores about 88%), so we report recall, precision, F1, PR-AUC and ROC-AUC. Models use class weights and the decision threshold is chosen on a validation period to maximise F1.'],
  ['How did you choose the final model?', 'By ROC-AUC on the validation period, not the test period, so the test set stays untouched. We also run expanding-window cross-validation on the early years; its lower, noisier AUC shows the signal is moderate and drifts over time.'],
  ['How is the network built?', 'Four tiers: manufacturing site → vendor → fulfilment channel (fulfil-via plus shipment mode) → destination country. Each shipment adds flow along its path, and edge weight is the total order value that travelled that link.'],
  ['Which graph algorithms did you use and why?', 'Betweenness centrality finds bridge nodes, PageRank finds nodes that carry weight, Louvain finds natural communities, and articulation points find single points of failure. We also rank every node by simulated impact, which is the most decision-relevant measure.'],
  ['Explain the cascading-failure model.', 'A chosen node fails. Then, repeatedly, any downstream node that has lost at least θ (default 50%) of its inbound value to failed nodes also fails. When no new node fails the cascade stops. Nodes that lose some, but less than θ, are marked degraded.'],
  ['What are the assumptions and limits of the cascade?', 'Value is the flow weight; propagation is downstream only; θ is a single threshold for all nodes; capacity of backups is a user-set surge fraction. These are modelling choices, so the simulator exposes θ and the surge as sliders to test sensitivity.'],
  ['How does machine learning connect to the graph?', 'Each node gets a risk value that blends its shrunk historical late rate with the average model score of its shipments. The Monte-Carlo stress test turns these into failure probabilities, fails many nodes at random, runs the cascade each time and reports the distribution of losses.'],
  ['How do you suggest recovery?', 'For every country and product lane that loses supply, we look for vendors with an unaffected path that already serve the same lane and assume they can absorb a fraction of their current volume. Lanes with no such vendor list candidates to qualify.'],
  ['What would you improve with more time?', 'Real disruption events or lead-time data for validation, node capacities, time-varying graphs, probabilistic calibration of the score, and a deployment with scheduled data refreshes.'],
]

export default function Methodology() {
  const m = useGet('/methodology')
  return (
    <div className="fade-in space-y-4">
      <PageHeader title="Methodology">How the numbers are produced, what they assume, and where they stop being reliable. Written to double as viva preparation.</PageHeader>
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

      <Panel title="Viva questions and answers" note="Open any question for a model answer.">
        <div className="divide-y divide-line">
          {VIVA.map(([qn, a]) => (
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
