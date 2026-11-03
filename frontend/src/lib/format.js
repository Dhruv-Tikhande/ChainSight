export const fmtInt = (n) => (n == null ? '–' : Math.round(n).toLocaleString('en-US'))

export const fmtUsd = (n) => {
  if (n == null) return '–'
  const a = Math.abs(n)
  if (a >= 1e9) return `$${(n / 1e9).toFixed(2)}B`
  if (a >= 1e6) return `$${(n / 1e6).toFixed(1)}M`
  if (a >= 1e3) return `$${(n / 1e3).toFixed(0)}K`
  return `$${n.toFixed(0)}`
}

export const fmtPct = (x, d = 1) => (x == null ? '–' : `${(100 * x).toFixed(d)}%`)
export const fmtNum = (x, d = 2) => (x == null ? '–' : Number(x).toFixed(d))

export const shorten = (s, n = 26) => (s && s.length > n ? s.slice(0, n - 1) + '…' : s)

export function downloadText(filename, text, type = 'text/plain') {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}
