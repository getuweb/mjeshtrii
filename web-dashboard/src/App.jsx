
import { Routes, Route, Navigate } from 'react-router-dom'
import { useAuth } from './contexts/AuthContext'
import Layout from './components/Layout'
import Login from './pages/Login'
import Register from './pages/Register'
import CustomerDashboard from './pages/customer/Dashboard'
import CustomerJobs from './pages/customer/Jobs'
import CustomerJobDetail from './pages/customer/JobDetail'
import LabourerDashboard from './pages/labourer/Dashboard'
import LabourerJobs from './pages/labourer/Jobs'
import LabourerOffers from './pages/labourer/Offers'
import AdminDashboard from './pages/admin/Dashboard'
import AdminUsers from './pages/admin/Users'
import AdminCategories from './pages/admin/Categories'
import Profile from './pages/Profile'
import LoadingSpinner from './components/LoadingSpinner'

function App() {
  const { user, loading } = useAuth()

  if (loading) {
    return <LoadingSpinner />
  }

  if (!user) {
    return (
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    )
  }

  return (
    <Layout>
      <Routes>
        {/* Customer Routes */}
        {user.role === 'customer' && (
          <>
            <Route path="/" element={<CustomerDashboard />} />
            <Route path="/jobs" element={<CustomerJobs />} />
            <Route path="/jobs/:id" element={<CustomerJobDetail />} />
          </>
        )}

        {/* Labourer Routes */}
        {user.role === 'labourer' && (
          <>
            <Route path="/" element={<LabourerDashboard />} />
            <Route path="/jobs" element={<LabourerJobs />} />
            <Route path="/offers" element={<LabourerOffers />} />
          </>
        )}

        {/* Admin Routes */}
        {user.role === 'admin' && (
          <>
            <Route path="/" element={<AdminDashboard />} />
            <Route path="/users" element={<AdminUsers />} />
            <Route path="/categories" element={<AdminCategories />} />
          </>
        )}

        {/* Common Routes */}
        <Route path="/profile" element={<Profile />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  )
}

export default App
