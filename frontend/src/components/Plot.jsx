import { useEffect, useRef, useState } from 'react'
import { baseLayout } from '../lib/theme'

let plotlyPromise
const loadPlotly = () => {
  if (!plotlyPromise) {
    plotlyPromise = import('plotly.js-dist-min').then((m) => {
      const P = m.default || m
      // world map outlines are served locally so the demo works offline
      P.setPlotConfig({ topojsonURL: '/topojson/' })
      return P
    })
  }
  return plotlyPromise
}

const merge = (a, b) => ({
  ...a,
  ...b,
  xaxis: { ...a.xaxis, ...(b.xaxis || {}) },
  yaxis: { ...a.yaxis, ...(b.yaxis || {}) },
  margin: { ...a.margin, ...(b.margin || {}) },
  legend: { ...a.legend, ...(b.legend || {}) },
})

/** Thin Plotly wrapper: redraws on data/layout change, resizes with its container. */
export default function Plot({ data, layout = {}, height = 320, onClick, label }) {
  const ref = useRef(null)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    let alive = true
    const el = ref.current
    loadPlotly().then((P) => {
      if (!alive || !el) return
      P.react(el, data, merge(baseLayout, { ...layout, height, autosize: true }), {
        displayModeBar: false, responsive: true, scrollZoom: false,
      }).then(() => {
        if (!alive) return
        setReady(true)
        if (onClick) {
          el.removeAllListeners?.('plotly_click')
          el.on('plotly_click', (e) => onClick(e.points[0]))
        }
      })
    })
    return () => { alive = false }
  }, [data, layout, height, onClick])

  useEffect(() => {
    const el = ref.current
    return () => { loadPlotly().then((P) => el && P.purge(el)) }
  }, [])

  return (
    <div role="img" aria-label={label} style={{ height }} className="relative w-full">
      <div ref={ref} style={{ height }} className="w-full" />
      {!ready && <div className="absolute inset-0 grid place-items-center text-mute text-xs">Loading chart…</div>}
    </div>
  )
}
