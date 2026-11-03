import { useEffect, useState } from 'react'

const BASE = '/api'

async function handle(res) {
  if (!res.ok) {
    let detail = res.statusText
    try {
      const j = await res.json()
      detail = typeof j.detail === 'string' ? j.detail : JSON.stringify(j.detail)
    } catch { /* keep status text */ }
    throw new Error(detail)
  }
  return res.json()
}

export const get = (path, signal) => fetch(BASE + path, { signal }).then(handle)
export const post = (path, body, signal) =>
  fetch(BASE + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  }).then(handle)

export const upload = (path, file) => {
  const fd = new FormData()
  fd.append('file', file)
  return fetch(BASE + path, { method: 'POST', body: fd }).then(handle)
}

/** GET hook. Re-fetches whenever `path` changes; pass null to skip. */
export function useGet(path) {
  const [state, setState] = useState({ data: null, loading: !!path, error: null })
  useEffect(() => {
    if (!path) return undefined
    const ctrl = new AbortController()
    setState((s) => ({ data: s.data, loading: true, error: null }))
    get(path, ctrl.signal)
      .then((data) => setState({ data, loading: false, error: null }))
      .catch((error) => {
        if (error.name !== 'AbortError') setState({ data: null, loading: false, error })
      })
    return () => ctrl.abort()
  }, [path])
  return state
}

export const qs = (params) => {
  const p = Object.entries(params).filter(([, v]) => v !== '' && v != null)
  return p.length ? '?' + p.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&') : ''
}
