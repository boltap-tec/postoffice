import { lazy, Suspense, Component } from 'react'
import { Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { configured } from './supabase'
import { AuthProvider, useAuth, ModuleCtx } from './auth'
import Layout from './components/Layout'
import Credit from './components/Credit'
import Login from './pages/Login'
import Home from './pages/Home'
import Divisions from './pages/Divisions'
import Users from './pages/Users'
import Offices from './pages/Offices'
import AadharDashboard from './pages/AadharDashboard'
import AadharReport from './pages/AadharReport'
import PublicEntry from './pages/PublicEntry'
const AadharTargets = lazy(() => import('./pages/AadharTargets'))
const AadharUpload = lazy(() => import('./pages/AadharUpload'))
const AadharUidai = lazy(() => import('./pages/AadharUidai'))
const AreaCollect = lazy(() => import('./pages/AreaCollect'))
const AreaDirectory = lazy(() => import('./pages/AreaCollect').then((m) => ({ default: m.AreaDirectory })))
const AreaAdmin = lazy(() => import('./pages/AreaAdmin'))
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
const CccComplaints = lazy(() => import('./pages/ccc/Ccc').then((m) => ({ default: m.Complaints })))
const CccRti = lazy(() => import('./pages/ccc/Ccc').then((m) => ({ default: m.Rti })))
const Booking = lazy(() => import('./pages/booking/Booking'))
const BookingUpload = lazy(() => import('./pages/booking/BookingUpload'))
const BookingPayments = lazy(() => import('./pages/booking/BookingPayments'))
const Missent = lazy(() => import('./pages/missent/Missent'))
const MissentPublic = lazy(() => import('./pages/missent/MissentEntry'))
const Spm = lazy(() => import('./pages/spm/Spm'))
const Posb = lazy(() => import('./pages/posb/Posb'))
const PosbUpload = lazy(() => import('./pages/posb/PosbUpload'))
const Pincodes = lazy(() => import('./pages/missent/Pincodes'))
const itPage = (file, name = 'default') => lazy(() => import(`./pages/it/${file}.jsx`).then((m) => ({ default: m[name] })))

// IT Asset Desk (System Admin module)
const IT_ROUTES = [
  ['', itPage('ItHome')], ['assets', itPage('Assets')], ['assets/new', itPage('AssetForm'), true], ['assets/:id', itPage('AssetView')],
  ['assets/:id/edit', itPage('AssetForm'), true], ['stock', itPage('Assets', 'InStock')],
  ['transfers', itPage('ActionLog', 'Transfers')], ['status-changes', itPage('ActionLog', 'StatusChanges')],
  ['services', itPage('ActionLog', 'Services')], ['refills', itPage('ActionLog', 'Refills')],
  ['requirements', itPage('Lists', 'Requirements')], ['tasks', itPage('Lists', 'Tasks')], ['issues', itPage('Lists', 'Issues')],
  ['aadhaar', itPage('Lists', 'AadhaarKits')], ['network', itPage('Lists', 'Network')], ['updates', itPage('Lists', 'UpdateTracker')],
  ['categories', itPage('Lists', 'Categories')], ['statuses', itPage('Lists', 'Statuses')],
  ['report/office', itPage('Reports', 'OfficeAssetReport')], ['report/product', itPage('Reports', 'ProductWiseReport')],
  ['report/cost', itPage('Reports', 'CostReportPage')], ['import', itPage('ItImport'), true],
]

const STOCK_ROUTES = [
  ['', StockHome], ['vendors', Vendors], ['items', Items], ['accounts', AccountCodes], ['purchases', Purchases],
  ['indents', SaleIndent], ['ack', AckStatus], ['main', MainStock], ['invoice', InvoiceReport],
  ['purchase-report', PurchaseReport], ['import', StockImport, true],
]

// module: the screen belongs to that module (needs View); edit: the screen only changes data (needs Edit).
function Protected({ children, superOnly, module, edit, users }) {
  const { session, profile, loading, isSuper, levelOf, canManageUsers } = useAuth()
  const { pathname } = useLocation()
  if (loading) return <div className="center loading"><span className="spinner" />Loading…</div>
  if (!session) return <Navigate to="/login" replace />
  if (!profile) return <div className="center loading"><span className="spinner" />Loading profile…</div>
  if (superOnly && !isSuper) return <Navigate to="/" replace />
  if (users && !canManageUsers) return <Navigate to="/" replace />
  const blocked = module && levelOf(module) < (edit ? 2 : 1)
  return (
    <Layout>
      <ModuleCtx.Provider value={module || null}>
        {blocked ? <NoAccess edit={edit && levelOf(module) >= 1} /> : (
          // Keyed by path: a fresh boundary shows the spinner right away instead of React
          // holding the previous page on screen while the next page's code downloads.
          <PageBoundary key={pathname}>
            <Suspense fallback={<div className="loading"><span className="spinner" />Loading…</div>}>{children}</Suspense>
          </PageBoundary>
        )}
      </ModuleCtx.Provider>
    </Layout>
  )
}

// A page's code failed to load (usually the site was redeployed while this tab was open,
// so the old file names no longer exist). Reload once to pick up the new version.
class PageBoundary extends Component {
  state = { error: null }
  static getDerivedStateFromError(error) { return { error } }
  componentDidCatch(error) {
    const chunk = /dynamically imported module|Failed to fetch|Importing a module script failed|error loading/i.test(String(error?.message))
    const key = 'chunk-reload:' + window.location.pathname
    if (chunk && !sessionStorage.getItem(key)) { sessionStorage.setItem(key, '1'); window.location.reload() }
  }
  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="card warn">
        This page could not be loaded. <button className="btn sm" onClick={() => window.location.reload()}>Reload</button>
      </div>
    )
  }
}

function NoAccess({ edit }) {
  return (
    <div className="card warn">
      {edit ? 'You have view-only access to this module, so this screen is not available.' : 'You do not have access to this module.'}{' '}
      Ask your division admin or the module admin for access.
    </div>
  )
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
        <Route path="/area/:slug" element={<Suspense fallback={<div className="center loading"><span className="spinner" />Loading…</div>}><AreaCollect /></Suspense>} />
        <Route path="/area/:slug/directory" element={<Suspense fallback={<div className="center loading"><span className="spinner" />Loading…</div>}><AreaDirectory /></Suspense>} />
        <Route path="/missent/:slug" element={<Suspense fallback={<div className="center loading"><span className="spinner" />Loading…</div>}><MissentPublic /></Suspense>} />
        <Route path="/" element={<Protected><Home /></Protected>} />
        <Route path="/aadhar" element={<Protected module="aadhar"><AadharDashboard /></Protected>} />
        <Route path="/aadhar/report" element={<Protected module="aadhar"><AadharReport /></Protected>} />
        <Route path="/aadhar/targets" element={<Protected module="aadhar"><AadharTargets /></Protected>} />
        <Route path="/aadhar/upload" element={<Protected module="aadhar"><AadharUpload /></Protected>} />
        <Route path="/aadhar/uidai" element={<Protected module="aadhar"><AadharUidai /></Protected>} />
        <Route path="/area" element={<Protected module="area"><AreaAdmin /></Protected>} />
        <Route path="/ccc" element={<Navigate to="/ccc/complaints" replace />} />
        <Route path="/ccc/complaints" element={<Protected module="ccc"><CccComplaints /></Protected>} />
        <Route path="/ccc/rti" element={<Protected module="ccc"><CccRti /></Protected>} />
        {[['', 'overview'], ['/products', 'products'], ['/offices', 'offices'], ['/nil', 'nil']].map(([p, view]) => (
          <Route key={view} path={`/booking${p}`} element={<Protected module="booking"><Booking view={view} /></Protected>} />
        ))}
        <Route path="/booking/payments" element={<Protected module="booking"><BookingPayments /></Protected>} />
        <Route path="/booking/upload" element={<Protected module="booking" edit><BookingUpload /></Protected>} />
        <Route path="/missent" element={<Protected module="missent"><Missent /></Protected>} />
        <Route path="/spm" element={<Protected module="spm"><Spm /></Protected>} />
        {[['', 'overview'], ['/report', 'report'], ['/targets', 'targets']].map(([p, view]) => (
          <Route key={view} path={`/posb${p}`} element={<Protected module="posb"><Posb view={view} /></Protected>} />
        ))}
        <Route path="/posb/upload" element={<Protected module="posb" edit><PosbUpload /></Protected>} />
        <Route path="/pincodes" element={<Protected superOnly><Pincodes /></Protected>} />
        <Route path="/mmu" element={<Protected><MmuReport /></Protected>} />
        <Route path="/map" element={<Protected><OfficeMap /></Protected>} />
        <Route path="/offices" element={<Protected><Offices /></Protected>} />
        {STOCK_ROUTES.map(([p, C, edit]) => <Route key={p} path={`/stock/${p}`} element={<Protected module="stock" edit={edit}><C /></Protected>} />)}
        {IT_ROUTES.map(([p, C, edit]) => <Route key={p} path={`/it/${p}`} element={<Protected module="system_admin" edit={edit}><C /></Protected>} />)}
        <Route path="/divisions" element={<Protected superOnly><Divisions /></Protected>} />
        <Route path="/users" element={<Protected users><Users /></Protected>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <Credit />
    </AuthProvider>
  )
}
