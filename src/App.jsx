import { Routes, Route, Navigate } from 'react-router-dom'
import { configured } from './supabase'
import { AuthProvider, useAuth } from './auth'
import Layout from './components/Layout'
import Login from './pages/Login'
import Home from './pages/Home'
import Divisions from './pages/Divisions'
import Offices from './pages/Offices'
import AadharDashboard from './pages/AadharDashboard'
import AadharReport from './pages/AadharReport'
import PublicEntry from './pages/PublicEntry'

function Protected({ children, superOnly }) {
  const { session, profile, loading, isSuper } = useAuth()
  if (loading) return <div className="center muted">Loading…</div>
  if (!session) return <Navigate to="/login" replace />
  if (!profile) return <div className="center muted">Loading profile…</div>
  if (superOnly && !isSuper) return <Navigate to="/" replace />
  return <Layout>{children}</Layout>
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
  if (!configured) return <NotConfigured />
  return (
    <AuthProvider>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/d/:slug" element={<PublicEntry />} />
        <Route path="/" element={<Protected><Home /></Protected>} />
        <Route path="/aadhar" element={<Protected><AadharDashboard /></Protected>} />
        <Route path="/aadhar/report" element={<Protected><AadharReport /></Protected>} />
        <Route path="/offices" element={<Protected><Offices /></Protected>} />
        <Route path="/divisions" element={<Protected superOnly><Divisions /></Protected>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AuthProvider>
  )
}
