import { Download, Printer } from 'lucide-react'
import { Async, Button, DataTable, PageHeader, Panel, Severity } from '../components/ui'
import { get, useGet } from '../lib/api'
import { downloadText, fmtInt, fmtPct, fmtUsd } from '../lib/format'

const ORDER = { critical: 0, warn: 1, info: 2 }
const PRIORITY = { High: 'text-crit', Medium: 'text-serious', Low: 'text-ink2' }

async function exportMarkdown(d) {
  const dash = await get('/dashboard')
  const k = dash.kpis
  const md = [
    '# ChainSight: supply chain risk report', '',
    `Shipments analysed: ${fmtInt(k.shipments)} (${fmtUsd(k.value)}), on-time rate ${fmtPct(k.on_time_rate)}.`, '',
    '## Findings', '',
    ...d.findings.map((f) => `- **${f.title}** (${f.severity}). ${f.detail}`), '',
    '## Recommendations', '',
    ...d.recommendations.map((r) => `- **[${r.priority}]** ${r.action} _${r.why}_`), '',
  ].join('\n')
  downloadText('chainsight_report.md', md, 'text/markdown')
}

export default function Insights() {
  const ins = useGet('/insights')
  return (
    <div className="fade-in space-y-4">
      <PageHeader title="Insights and recommendations"
        actions={ins.data && (
          <div className="flex gap-2 print:hidden">
            <Button variant="ghost" onClick={() => exportMarkdown(ins.data)}><Download size={14} /> Download report</Button>
            <Button variant="ghost" onClick={() => window.print()}><Printer size={14} /> Print</Button>
          </div>)}>
        Findings written from the data, the model and the network simulation. Every number updates when the pipeline is re-run.
      </PageHeader>
      <Async state={ins}>{(d) => {
        const findings = d.findings.slice().sort((a, b) => ORDER[a.severity] - ORDER[b.severity])
        return (
          <div className="grid gap-4 xl:grid-cols-[1.4fr_1fr]">
            <div className="space-y-3">
              {findings.map((f) => (
                <article key={f.title} className="rounded-[5px] border border-line bg-panel p-4">
                  <div className="flex flex-wrap items-center gap-2"><Severity level={f.severity} /><span className="text-[12.5px] text-mute">{f.category}</span></div>
                  <h2 className="mt-1.5 text-[15.5px] font-semibold leading-snug text-ink">{f.title}</h2>
                  <p className="mt-1 max-w-[70ch] text-[13.5px] text-ink2">{f.detail}</p>
                </article>
              ))}
            </div>
            <Panel title="Recommended actions" note="Ordered by priority" pad={false} className="h-fit">
              <div className="p-3">
                <DataTable maxHeight={900} columns={[
                  { key: 'priority', label: 'Priority', render: (r) => <b className={PRIORITY[r.priority]}>{r.priority}</b> },
                  { key: 'action', label: 'Action', render: (r) => <div><div className="font-medium">{r.action}</div><div className="text-[12.5px] text-mute">{r.why}</div></div> },
                ]} rows={d.recommendations.slice().sort((a, b) => ['High', 'Medium', 'Low'].indexOf(a.priority) - ['High', 'Medium', 'Low'].indexOf(b.priority))} />
              </div>
            </Panel>
          </div>
        )
      }}</Async>
    </div>
  )
}
