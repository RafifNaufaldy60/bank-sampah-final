import { Link, Navigate } from 'react-router-dom'
import RootLayout from '../layouts/RootLayout'
import ProtectedRoute from '../components/ProtectedRoute'
import GuestRoute from '../components/GuestRoute'
// Keep global styles in their original cascade order across lazy navigations.
import '../styles/info-harga.css'
import '../styles/jadwal-layanan.css'
import HomePage from '../pages/HomePage'
import AccountHome from '../pages/AccountHome'
import PengelolaLayout from '../layouts/PengelolaLayout'

import PlaceholderPage from '../pages/pengelola/PlaceholderPage'
import RouteError from '../components/pengelola/RouteError'
import { InitialFallback } from '../components/pengelola/SummarySkeleton'
import { managerMenu } from '../components/pengelola/navigation'
import { createSessionLoaders } from './session'
import ChairGuard from '../components/pengelola/ChairGuard'
import KelolaAkunPage from '../pages/pengelola/KelolaAkunPage'
import { createApprovalRoutes } from './approvals'
import { createHistoryRoutes } from './history'
import '../styles/history.css'
import KelolaJadwalPage from '../pages/pengelola/KelolaJadwalPage'
import '../styles/catatan-setoran.css'
import { createScheduleRoutes } from './schedules'

import AccountLayout from '../layouts/AccountLayout'
import '../styles/balance.css'
import { balanceLoader } from './balance'

const lazyPage = load => ({ Component: async () => (await load()).default })

export function createAppRoutes(store) {
  const loaders = createSessionLoaders(store)
  const approvals = createApprovalRoutes(store, loaders)
  const history = createHistoryRoutes(store, loaders)
  const schedules = createScheduleRoutes(store, loaders)
  return [{
    element: <RootLayout />, loader: loaders.bootstrap, HydrateFallback: InitialFallback, errorElement: <RouteError />,
    children: [
      { index: true, element: <HomePage /> },
      { element: <GuestRoute />, children: [{ path: 'login', lazy: lazyPage(() => import('../pages/Login')) }, { path: 'register', lazy: lazyPage(() => import('../pages/Register')) }] },
      { element: <ProtectedRoute />, children: [{ element: <AccountLayout />, children: [
        { path: 'info-harga', lazy: lazyPage(() => import('../pages/InfoHargaPage')) },
        { path: 'jadwal-layanan', lazy: lazyPage(() => import('../pages/JadwalLayananPage')) },
        { path: 'akun', element: <AccountHome /> },
        { path: 'akun/saldo-riwayat', loader: balanceLoader(store, loaders), lazy: lazyPage(() => import('../pages/BalancePage')), errorElement: <RouteError /> },
      ] }] },
      { path: 'pengelola', loader: loaders.manager, element: <PengelolaLayout />, errorElement: <RouteError />, children: [
        { index: true, element: <Navigate to="ringkasan" replace /> },
        { path: 'ringkasan', loader: loaders.summary, lazy: lazyPage(() => import('../pages/pengelola/RingkasanPage')), errorElement: <RouteError /> },
        { path: 'riwayat-nasabah', loader: history.loader, lazy: lazyPage(() => import('../pages/pengelola/RiwayatNasabahPage')), errorElement: <RouteError /> },
        { path: 'catatan-setoran', loader: loaders.manager, lazy: lazyPage(() => import('../pages/pengelola/CatatanSetoranPage')), errorElement: <RouteError /> },
        ...['kelola-jadwal', 'kelola-jadwal/tambah', 'kelola-jadwal/:id/edit'].map((path, index) => ({
          path, loader: schedules.loader, action: schedules.action, element: <KelolaJadwalPage form={index > 0} />, errorElement: <RouteError />,
        })),
        { path: 'kelola-jadwal/pengajuan-penjemputan', loader: loaders.manager, element: <PlaceholderPage title="Pengajuan Penjemputan" />, errorElement: <RouteError /> },
        { path: 'persetujuan-akun', loader: approvals.loader, action: approvals.action, element: <ChairGuard><KelolaAkunPage /></ChairGuard>, errorElement: <RouteError /> },
        ...managerMenu.filter(item => !['ringkasan', 'riwayat-nasabah', 'kelola-jadwal'].includes(item.path) && !item.chairOnly).map(item => ({
          path: item.path, loader: loaders.manager,
          element: <PlaceholderPage title={item.title || item.label} />, errorElement: <RouteError />,
        })),
      ] },
      { path: '*', element: <main className="session-screen"><h1>Halaman tidak ditemukan</h1><Link to="/">Kembali ke Beranda</Link></main> },
    ],
  }]
}
