import { useMemo, useState } from 'react'
import Plot from '../components/Plot'
import { Async, DataTable, PageHeader, Panel, Select } from '../components/ui'
import { useGet } from '../lib/api'
import { fmtInt, fmtNum, fmtPct } from '../lib/format'
import { C } from '../lib/theme'

const MODEL_COLOR = { 'Logistic Regression': '#2a78d6', 'Random Forest': '#eb6834', 'Gradient Boosting': '#1baf7a', XGBoost: '#eda100' }

export default function ModelLab() {
  const m = useGet('/models')
  return (
    <div className="fade-in space-y-4">
      <PageHeader title="Model lab">
        Four classifiers trained on the past and tested on the future. The winner is chosen on a validation period, never on the test set.
      </PageHeader>
      <Async state={m}>{(d) => <Body d={d} />}</Async>
    </div>
  )
}

function Body({ d }) {
  const names = Object.keys(d.models)
  const [sel, setSel] = useState(d.best_model)
  const sp = d.split
  const rows = names.map((n) => ({ name: n, ...d.models[n].metrics }))
  const cm = d.models[sel].confusion
  const imp = d.importance.slice(0, 12).slice().reverse()
  const metricSet = [['roc_auc', 'ROC-AUC', '#2a78d6'], ['recall', 'Recall', '#eb6834'], ['precision', 'Precision', '#1baf7a'], ['f1', 'F1', '#eda100']]
  const tn = cm[0][0], fp = cm[0][1], fn = cm[1][0], tp = cm[1][1]
  const bands = d.bands
  const bestTest = names.reduce((a, b) => (d.models[a].metrics.roc_auc >= d.models[b].metrics.roc_auc ? a : b))

  return (
    <>
      <Panel title="Scoreboard" note={`Held-out future: ${sp.test_start} to ${sp.test_end}, ${fmtInt(sp.test_n)} shipments, ${fmtPct(sp.late_rate.test)} late.`} pad={false}>
        <div className="p-3">
          <DataTable maxHeight={300}
            columns={[
              { key: 'name', label: 'Model', render: (r) => (
                <span className="inline-flex items-center gap-2 font-medium"><span className="inline-block size-2.5 rounded-full" style={{ background: MODEL_COLOR[r.name] }} />{r.name}
                  {r.name === d.best_model && <span className="rounded bg-accent-soft px-1.5 py-0.5 text-[11.5px] font-semibold text-accent">Selected</span>}</span>) },
              { key: 'roc_auc', label: 'ROC-AUC', align: 'right', render: (r) => fmtNum(r.roc_auc) },
              { key: 'pr_auc', label: 'PR-AUC', align: 'right', render: (r) => fmtNum(r.pr_auc) },
              { key: 'recall', label: 'Recall', align: 'right', render: (r) => fmtNum(r.recall) },
              { key: 'precision', label: 'Precision', align: 'right', render: (r) => fmtNum(r.precision) },
              { key: 'f1', label: 'F1', align: 'right', render: (r) => fmtNum(r.f1) },
              { key: 'accuracy', label: 'Accuracy', align: 'right', render: (r) => fmtNum(r.accuracy) },
              { key: 'val', label: 'Validation AUC', align: 'right', render: (r) => fmtNum(r.val_roc_auc) },
              { key: 'cv', label: 'Early-years CV AUC', align: 'right', render: (r) => (r.cv_auc_mean == null ? '–' : `${fmtNum(r.cv_auc_mean)} ± ${fmtNum(r.cv_auc_std)}`) },
            ]} rows={rows} />
          {bestTest !== d.best_model && (
            <p className="mt-2 rounded bg-accent-soft px-3 py-2 text-[12.5px] text-ink2">
              <b className="text-ink">Why {d.best_model} and not {bestTest}?</b> {bestTest} scores a little higher on the test period, but the model was fixed using the validation period only. Switching after peeking at test results would make the test score optimistic, so we keep the protocol honest.
            </p>
          )}
          <p className="mt-2 text-[12.5px] text-mute">
            Accuracy looks poor on purpose: a model that always says "on time" would be {fmtPct(d.baseline.accuracy, 0)} accurate and catch zero late shipments (recall 0). We tune the decision threshold for F1 on the validation period, so these models trade accuracy for catching late shipments.
          </p>
        </div>
      </Panel>

      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title="Metrics side by side">
          <Plot label="Model metric comparison" height={300}
            data={metricSet.map(([k, label, color]) => ({ type: 'bar', name: label, x: names, y: names.map((n) => d.models[n].metrics[k]), marker: { color },
              hovertemplate: `%{x}<br>${label} %{y:.2f}<extra></extra>` }))}
            layout={{ barmode: 'group', bargap: 0.25, bargroupgap: 0.08, yaxis: { range: [0, 1] }, margin: { l: 40, r: 8, t: 30, b: 60 } }} />
        </Panel>
        <Panel title="ROC curves" note="Higher and further left is better. The dotted line is guessing.">
          <Plot label="ROC curves" height={300}
            data={[
              ...names.map((n) => ({ type: 'scatter', mode: 'lines', name: `${n} (${fmtNum(d.models[n].metrics.roc_auc)})`, x: d.models[n].roc.fpr, y: d.models[n].roc.tpr, line: { color: MODEL_COLOR[n], width: n === d.best_model ? 3 : 1.8 }, hovertemplate: `${n}<br>FPR %{x:.2f}, TPR %{y:.2f}<extra></extra>` })),
              { type: 'scatter', mode: 'lines', name: 'Guessing', x: [0, 1], y: [0, 1], line: { color: C.slate, dash: 'dot', width: 1.5 }, hoverinfo: 'skip' },
            ]}
            layout={{ xaxis: { title: { text: 'False positive rate' }, range: [0, 1] }, yaxis: { title: { text: 'True positive rate' }, range: [0, 1] }, margin: { l: 52, r: 8, t: 34, b: 46 }, legend: { y: 1.2 } }} />
        </Panel>
      </div>

      <div className="grid gap-4 xl:grid-cols-[1.1fr_1fr]">
        <Panel title="What the selected model relies on" note="Permutation importance on the future test set: how much ROC-AUC drops when a feature is shuffled."
          table={{ columns: [{ key: 'f', label: 'Feature' }, { key: 'v', label: 'AUC drop', align: 'right' }], rows: d.importance.slice(0, 12).map((x) => ({ f: x.label, v: x.importance.toFixed(4) })) }}>
          <Plot label="Feature importance" height={340}
            data={[{ type: 'bar', orientation: 'h', y: imp.map((x) => x.label), x: imp.map((x) => x.importance),
              error_x: { type: 'data', array: imp.map((x) => x.std), color: C.slate, thickness: 1.2, width: 3 }, marker: { color: C.blue },
              hovertemplate: '%{y}<br>AUC drop %{x:.4f}<extra></extra>' }]}
            layout={{ margin: { l: 210, r: 12, t: 4, b: 40 }, xaxis: { title: { text: 'Drop in ROC-AUC when shuffled' } } }} />
        </Panel>

        <Panel title="Confusion matrix"
          actions={<div className="w-48"><Select aria-label="Model" value={sel} onChange={setSel} options={names} /></div>}>
          <Plot label="Confusion matrix" height={250}
            data={[{ type: 'heatmap', x: ['Predicted on time', 'Predicted late'], y: ['Actually on time', 'Actually late'], z: cm, xgap: 3, ygap: 3,
              colorscale: [[0, '#eef3f8'], [1, '#256abf']], showscale: false, text: cm.map((r) => r.map((v) => fmtInt(v))), texttemplate: '%{text}', textfont: { size: 18, color: '#14212c' },
              hovertemplate: '%{y}, %{x}<br>%{z:,} shipments<extra></extra>' }]}
            layout={{ margin: { l: 110, r: 8, t: 4, b: 40 }, yaxis: { autorange: 'reversed' } }} />
          <p className="text-[12.5px] text-ink2">
            Catches <b>{tp}</b> of {tp + fn} late shipments ({fmtPct(tp / (tp + fn), 0)}) and raises <b>{fp}</b> false alarms against {tn} correct on-time calls.
          </p>
        </Panel>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title="Does a higher score mean more late shipments?" note="Observed late rate by score band on the held-out future (selected model).">
          <Plot label="Observed late rate by score band" height={230}
            data={[{ type: 'bar', x: bands.map((b) => b.band), y: bands.map((b) => b.late_rate), marker: { color: ['#0ca30c', '#eda100', '#d03b3b'] },
              text: bands.map((b) => `${fmtPct(b.late_rate, 0)}  (n=${fmtInt(b.n)})`), textposition: 'outside', cliponaxis: false,
              hovertemplate: '%{x} band<br>%{y:.1%} late<extra></extra>' }]}
            layout={{ yaxis: { tickformat: '.0%', range: [0, Math.max(...bands.map((b) => b.late_rate || 0)) * 1.3] }, margin: { l: 44, r: 8, t: 14, b: 36 }, bargap: 0.5 }} />
          <p className="text-[12.5px] text-ink2">Low-band shipments are rarely late; High-band shipments are late several times as often. That ordering is what makes the score useful for triage.</p>
        </Panel>

        <Panel title="How it was tested">
          <ol className="space-y-2 text-[13.5px] text-ink2">
            <li><b className="text-ink">Chronological split.</b> Train on {fmtInt(sp.train_n)} shipments up to {sp.train_end}, validate on the next {fmtInt(sp.val_n)}, test on the final {fmtInt(sp.test_n)}. A random split would let the model peek at the future.</li>
            <li><b className="text-ink">No leakage.</b> Features are limited to what is known when an order is placed. Vendor and lane track records only count deliveries that had already happened before the shipment's scheduled date.</li>
            <li><b className="text-ink">Imbalance handled.</b> Only {fmtPct(sp.late_rate.train, 0)} of training shipments were late, so models use class weights and the threshold is tuned on validation data.</li>
            <li><b className="text-ink">Honest caveat.</b> The early-years CV AUC is lower than the final test AUC and varies a lot between folds: late delivery is only moderately predictable and the pattern drifts over time. Treat scores as a triage aid.</li>
            <li><b className="text-ink">A drift warning.</b> The strongest driver, vendor track-record size, partly stands in for how far into the programme a shipment is, so some of what the model learns is a time effect, not a cause you can act on.</li>
          </ol>
        </Panel>
      </div>
    </>
  )
}
