import { lazy, Suspense } from 'react'
import { Routes, Route, Navigate } from 'react-router-dom'
import { configured } from './supabase'
import { AuthProvider, useAuth } from './auth'
import Layout from './components/Layout'
import Credit from './components/Credit'
import Login from './pages/Login'
import Home from './pages/Home'
import Divisions from './pages/Divisions'
import Offices from './pages/Offices'
import AadharDashboard from './pages/AadharDashboard'
import AadharReport from './pages/AadharReport'
import PublicEntry from './pages/PublicEntry'
const MmuReport = lazy(() => import('./pages/MmuReport'))
const OfficeMap = lazy(() => import('./pages/OfficeMap'))
const StockHome = lazy(() => import('./pages/stock/StockHome'))
const Vendors = lazy(() => import('./pages/stock/Vendors'))
const Items = lazy(() => import('./pages/stock/Items'))
const AccountCodes = lazy(() => import('./pages/stock/AccountCodes'))
const Purchases = lazy(() => import('./pages/stock/Purchases'))
const SaleIndent = lazy(() => import('./pages/stock/SaleIndent'))
const AckStatus = lazy(() => import('./pages/stock/AckStatus'))
const MainStock = lazy(() => import('./pages/stock/MainStock'))
const InvoiceReport = lazy(() => import('./pages/stock/InvoiceReport'))
const PurchaseReport = lazy(() => import('./pages/stock/PurchaseReport'))
const StockImport = lazy(() => import('./pages/stock/StockImport'))
const itPage = (file, name = 'default') => lazy(() => import(`./pages/it/${file}.jsx`).then((m) => ({ default: m[name] })))

// IT Asset Desk (System Admin module)
const IT_ROUTES = [
  ['', itPage('ItHome')], ['assets', itPage('Assets')], ['assets/new', itPage('AssetForm')], ['assets/:id', itPage('AssetView')],
  ['assets/:id/edit', itPage('AssetForm')], ['stock', itPage('Assets', 'InStock')],
  ['transfers', itPage('ActionLog', 'Transfers')], ['status-changes', itPage('ActionLog', 'StatusChanges')],
  ['services', itPage('ActionLog', 'Services')], ['refills', itPage('ActionLog', 'Refills')],
  ['requirements', itPage('Lists', 'Requirements')], ['tasks', itPage('Lists', 'Tasks')], ['issues', itPage('Lists', 'Issues')],
  ['aadhaar', itPage('Lists', 'AadhaarKits')], ['network', itPage('Lists', 'Network')], ['updates', itPage('Lists', 'UpdateTracker')],
  ['categories', itPage('Lists', 'Categories')], ['statuses', itPage('Lists', 'Statuses')],
  ['report/office', itPage('Reports', 'OfficeAssetReport')], ['report/product', itPage('Reports', 'ProductWiseReport')],
  ['report/cost', itPage('Reports', 'CostReportPage')], ['import', itPage('ItImport')],
]

const STOCK_ROUTES = [
  ['', StockHome], ['vendors', Vendors], ['items', Items], ['accounts', AccountCodes], ['purchases', Purchases],
  ['indents', SaleIndent], ['ack', AckStatus], ['main', MainStock], ['invoice', InvoiceReport],
  ['purchase-report', PurchaseReport], ['import', StockImport],
]

function Protected({ children, superOnly }) {
  const { session, profile, loading, isSuper } = useAuth()
  if (loading) return <div className="center loading"><span className="spinner" />Loading…</div>
  if (!session) return <Navigate to="/login" replace />
  if (!profile) return <div className="center loading"><span className="spinner" />Loading profile…</div>
  if (superOnly && !isSuper) return <Navigate to="/" replace />
  return <Layout><Suspense fallback={<div className="loading"><span className="spinner" />Loading…</div>}>{children}</Suspense></Layout>
}

function NotConfigured() {
  return (
    <div className="center">
      <div className="card" style={{ maxWidth: 520 }}>
        <h2>Setup needed</h2>
        <p>Supabase is not connected yet. Add <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> to
          <code> .env.local</code> (local) or Vercel Environment Variables, then rebuild. See README.md.</p>
      </div>
    </div>
  )
}

export default function App() {
  if (!configured) return <><NotConfigured /><Credit /></>
  return (
    <AuthProvider>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/d/:slug" element={<PublicEntry />} />
        <Route path="/" element={<Protected><Home /></Protected>} />
        <Route path="/aadhar" element={<Protected><AadharDashboard /></Protected>} />
        <Route path="/aadhar/report" element={<Protected><AadharReport /></Protected>} />
        <Route path="/mmu" element={<Protected><MmuReport /></Protected>} />
        <Route path="/map" element={<Protected><OfficeMap /></Protected>} />
        <Route path="/offices" element={<Protected><Offices /></Protected>} />
        {STOCK_ROUTES.map(([p, C]) => <Route key={p} path={`/stock/${p}`} element={<Protected><C /></Protected>} />)}
        {IT_ROUTES.map(([p, C]) => <Route key={p} path={`/it/${p}`} element={<Protected><C /></Protected>} />)}
        <Route path="/divisions" element={<Protected superOnly><Divisions /></Protected>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <Credit />
    </AuthProvider>
  )
}
