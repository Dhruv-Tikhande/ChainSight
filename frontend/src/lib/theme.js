// Colours validated with the dataviz palette tooling (categorical slots + status colours).
export const C = {
  ink: '#14212c', ink2: '#3d4d5b', mute: '#5b6b78', line: '#dbe2e8', grid: '#e8edf1',
  blue: '#2a78d6', blue500: '#256abf', blue250: '#86b6ef', aqua: '#1baf7a', amber: '#eda100',
  pink: '#e87ba4', crit: '#d03b3b', serious: '#ec835a', good: '#0ca30c', slate: '#8b9aa7',
}

// Tier identity = colour + shape + column position (never colour alone).
export const TIERS = [
  { key: 'site', label: 'Manufacturing sites', short: 'Site', color: '#2a78d6', shape: 'round-rectangle' },
  { key: 'vendor', label: 'Vendors', short: 'Vendor', color: '#1baf7a', shape: 'ellipse' },
  { key: 'channel', label: 'Fulfilment channels', short: 'Channel', color: '#eda100', shape: 'hexagon' },
  { key: 'country', label: 'Destination countries', short: 'Country', color: '#e87ba4', shape: 'diamond' },
]

// Community colours: categorical slots in fixed order, remainder grey.
export const COMMUNITY = ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300', '#6250d6', '#e34948']

export const SEQ = [[0, '#cde2fb'], [0.35, '#6da7ec'], [0.7, '#256abf'], [1, '#0d366b']]
export const DIV = [[0, '#256abf'], [0.5, '#f0efec'], [1, '#d03b3b']]

export const STATUS = {
  origin: { color: '#d03b3b', label: 'Origin of failure' },
  failed: { color: '#d03b3b', label: 'Failed' },
  degraded: { color: '#ec835a', label: 'Degraded' },
  ok: { color: '#8b9aa7', label: 'Unaffected' },
}

export const baseLayout = {
  font: { family: 'Public Sans Variable, system-ui, sans-serif', size: 12, color: C.ink2 },
  paper_bgcolor: 'rgba(0,0,0,0)',
  plot_bgcolor: 'rgba(0,0,0,0)',
  margin: { l: 48, r: 12, t: 8, b: 40 },
  hovermode: 'closest',
  hoverlabel: { bgcolor: '#14212c', font: { color: '#fff', size: 12, family: 'Public Sans Variable, system-ui' }, bordercolor: '#14212c' },
  xaxis: { gridcolor: C.grid, linecolor: C.line, zeroline: false, tickfont: { color: C.mute }, automargin: true },
  yaxis: { gridcolor: C.grid, linecolor: C.line, zeroline: false, tickfont: { color: C.mute }, automargin: true },
  legend: { orientation: 'h', y: 1.12, x: 0, font: { size: 12 } },
}
