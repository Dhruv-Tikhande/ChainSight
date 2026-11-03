import { useState } from 'react'
import { AlertTriangle, Info, OctagonAlert, Table2, BarChart3 } from 'lucide-react'

export function PageHeader({ title, children, actions }) {
  return (
    <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="max-w-3xl">
        <h1 className="text-[22px] font-bold leading-tight text-ink">{title}</h1>
        {children && <p className="mt-1 text-[14px] text-ink2">{children}</p>}
      </div>
      {actions}
    </header>
  )
}

/** Flat white panel; optional table toggle gives every chart a text alternative. */
export function Panel({ title, note, actions, children, table, className = '', pad = true }) {
  const [asTable, setAsTable] = useState(false)
  return (
    <section className={`rounded-[5px] border border-line bg-panel ${className}`}>
      {(title || actions || table) && (
        <div className="flex items-start justify-between gap-3 px-4 pt-3">
          <div>
            {title && <h2 className="text-[14px] font-semibold text-ink">{title}</h2>}
            {note && <p className="mt-0.5 text-[12.5px] text-mute">{note}</p>}
          </div>
          <div className="flex items-center gap-2">
            {actions}
            {table && (
              <button
                type="button"
                onClick={() => setAsTable((v) => !v)}
                className="inline-flex items-center gap-1 rounded border border-line px-2 py-1 text-[12px] text-ink2 hover:bg-canvas"
                aria-pressed={asTable}
              >
                {asTable ? <BarChart3 size={13} /> : <Table2 size={13} />}
                {asTable ? 'Chart' : 'Table'}
              </button>
            )}
          </div>
        </div>
      )}
      <div className={pad ? 'p-4' : ''}>
        {table && asTable ? <DataTable columns={table.columns} rows={table.rows} /> : children}
      </div>
    </section>
  )
}

export function DataTable({ columns, rows, onRowClick, maxHeight = 360 }) {
  return (
    <div className="scroll-thin overflow-auto" style={{ maxHeight }}>
      <table className="w-full border-collapse text-[13px]">
        <thead className="sticky top-0 bg-panel">
          <tr>
            {columns.map((c) => (
              <th key={c.key} className={`border-b border-line px-2 py-1.5 font-semibold text-ink2 ${c.align === 'right' ? 'text-right' : 'text-left'}`}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} onClick={onRowClick ? () => onRowClick(r) : undefined}
              className={`border-b border-line/60 ${onRowClick ? 'cursor-pointer hover:bg-accent-soft' : ''}`}>
              {columns.map((c) => (
                <td key={c.key} className={`px-2 py-1.5 ${c.align === 'right' ? 'text-right' : ''}`}>
                  {c.render ? c.render(r) : r[c.key]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** One bar of headline numbers separated by hairlines (not a row of identical cards). */
export function KpiStrip({ items }) {
  return (
    <div className="grid grid-cols-2 gap-px overflow-hidden rounded-[5px] border border-line bg-line sm:grid-cols-3 xl:grid-cols-6">
      {items.map((k) => (
        <div key={k.label} className="bg-panel px-4 py-3">
          <div className="text-[12.5px] text-mute">{k.label}</div>
          <div className="mt-0.5 text-[24px] font-bold leading-tight text-ink">{k.value}</div>
          {k.sub && <div className="text-[12px] text-mute">{k.sub}</div>}
        </div>
      ))}
    </div>
  )
}

export function Field({ label, children, hint }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[12.5px] font-medium text-ink2">{label}</span>
      {children}
      {hint && <span className="mt-0.5 block text-[12px] text-mute">{hint}</span>}
    </label>
  )
}

const inputCls = 'w-full rounded border border-line bg-white px-2.5 py-1.5 text-[13.5px] text-ink focus:border-accent'

export function Select({ value, onChange, options, placeholder, className = '', ...rest }) {
  return (
    <select value={value ?? ''} onChange={(e) => onChange(e.target.value)} className={`${inputCls} ${className}`} {...rest}>
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {options.map((o) => {
        const v = typeof o === 'string' ? o : o.value
        const l = typeof o === 'string' ? o : o.label
        return <option key={v} value={v}>{l}</option>
      })}
    </select>
  )
}

export function TextInput(props) {
  return <input {...props} className={`${inputCls} ${props.className || ''}`} />
}

export function Segmented({ value, onChange, options, label }) {
  return (
    <div role="group" aria-label={label} className="inline-flex overflow-hidden rounded border border-line bg-white">
      {options.map((o) => (
        <button key={o.value} type="button" onClick={() => onChange(o.value)} aria-pressed={value === o.value}
          className={`px-2.5 py-1 text-[12.5px] ${value === o.value ? 'bg-rail text-white' : 'text-ink2 hover:bg-canvas'}`}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Button({ children, variant = 'primary', className = '', ...rest }) {
  const v = {
    primary: 'bg-accent text-white hover:bg-[#1d5aa3] disabled:opacity-50',
    danger: 'bg-crit text-white hover:bg-[#b83030] disabled:opacity-50',
    ghost: 'border border-line bg-white text-ink2 hover:bg-canvas disabled:opacity-50',
  }[variant]
  return <button type="button" className={`inline-flex items-center justify-center gap-1.5 rounded px-3 py-1.5 text-[13.5px] font-semibold ${v} ${className}`} {...rest}>{children}</button>
}

const SEV = {
  critical: { icon: OctagonAlert, cls: 'bg-crit-soft text-crit', label: 'Critical' },
  warn: { icon: AlertTriangle, cls: 'bg-serious-soft text-serious', label: 'Watch' },
  info: { icon: Info, cls: 'bg-accent-soft text-accent', label: 'Info' },
}
export function Severity({ level }) {
  const s = SEV[level] || SEV.info
  const Icon = s.icon
  return <span className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[12px] font-semibold ${s.cls}`}><Icon size={13} />{s.label}</span>
}

export function Loading({ text = 'Loading…' }) {
  return <div className="grid h-40 place-items-center text-[13px] text-mute">{text}</div>
}

export function ErrorBox({ error }) {
  return (
    <div role="alert" className="rounded border border-crit/30 bg-crit-soft p-3 text-[13px] text-crit">
      <strong>Something went wrong.</strong> {String(error?.message || error)}
      <div className="mt-1 text-ink2">Check that the API is running: <code>uvicorn app.main:app --port 8000</code> in <code>backend/</code>.</div>
    </div>
  )
}

export const Async = ({ state, children }) =>
  state.error ? <ErrorBox error={state.error} /> : !state.data ? <Loading /> : children(state.data)
