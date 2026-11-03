import { lazy, Suspense } from 'react'
import { NavLink, Route, Routes } from 'react-router-dom'
import {
  BarChart3, BookOpen, FlaskConical, Gauge, LayoutDashboard, Lightbulb, Network, Zap,
} from 'lucide-react'
import { useGet } from './lib/api'
import { fmtInt } from './lib/format'
import { Loading } from './components/ui'

const CommandCenter = lazy(() => import('./pages/CommandCenter'))
const RiskAnalytics = lazy(() => import('./pages/RiskAnalytics'))
const NetworkExplorer = lazy(() => import('./pages/NetworkExplorer'))
const Simulator = lazy(() => import('./pages/Simulator'))
const Predictor = lazy(() => import('./pages/Predictor'))
const ModelLab = lazy(() => import('./pages/ModelLab'))
const Insights = lazy(() => import('./pages/Insights'))
const Methodology = lazy(() => import('./pages/Methodology'))

const NAV = [
  { to: '/', label: 'Command center', icon: LayoutDashboard, end: true },
  { to: '/risk', label: 'Risk analytics', icon: BarChart3 },
  { to: '/network', label: 'Network explorer', icon: Network },
  { to: '/simulator', label: 'Disruption simulator', icon: Zap },
  { to: '/predictor', label: 'Risk predictor', icon: Gauge },
  { to: '/models', label: 'Model lab', icon: FlaskConical },
  { to: '/insights', label: 'Insights', icon: Lightbulb },
  { to: '/methodology', label: 'Methodology', icon: BookOpen },
]

function Logo() {
  return (
    <div className="flex items-center gap-2.5 px-5 pb-5 pt-5">
      <img src="/favicon.svg" alt="" width="30" height="30" />
      <div>
        <div className="text-[17px] font-bold leading-none text-white">ChainSight</div>
        <div className="mt-1 text-[11.5px] leading-none text-[#8fa6b8]">Supply chain risk lab</div>
      </div>
    </div>
  )
}

export default function App() {
  const health = useGet('/health')
  return (
    <div className="min-h-full lg:grid lg:grid-cols-[236px_1fr]">
      <aside className="bg-rail text-[#c9d6e0] lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col">
        <Logo />
        <nav aria-label="Main" className="scroll-thin flex gap-1 overflow-x-auto px-3 pb-3 lg:flex-1 lg:flex-col lg:overflow-visible">
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink key={to} to={to} end={end}
              className={({ isActive }) =>
                `flex shrink-0 items-center gap-2.5 rounded px-3 py-2 text-[14px] font-medium transition-colors ${isActive ? 'bg-rail2 text-white shadow-[inset_3px_0_0_#6da7ec]' : 'hover:bg-rail2/70 hover:text-white'}`}>
              <Icon size={17} aria-hidden /> {label}
            </NavLink>
          ))}
        </nav>
        <div className="hidden px-5 pb-5 text-[12px] leading-snug text-[#8fa6b8] lg:block">
          USAID SCMS delivery history<br />
          {health.data ? `${fmtInt(health.data.shipments)} shipments · ${health.data.nodes} network nodes` : 'Connecting to API…'}
        </div>
      </aside>
      <main className="min-w-0 px-4 py-5 sm:px-7 sm:py-6">
        <Suspense fallback={<Loading />}>
          <Routes>
            <Route path="/" element={<CommandCenter />} />
            <Route path="/risk" element={<RiskAnalytics />} />
            <Route path="/network" element={<NetworkExplorer />} />
            <Route path="/simulator" element={<Simulator />} />
            <Route path="/predictor" element={<Predictor />} />
            <Route path="/models" element={<ModelLab />} />
            <Route path="/insights" element={<Insights />} />
            <Route path="/methodology" element={<Methodology />} />
            <Route path="*" element={<Loading text="Page not found." />} />
          </Routes>
        </Suspense>
      </main>
    </div>
  )
}
