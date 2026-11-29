import { fireEvent, render, screen } from '@testing-library/react'
import { createMemoryRouter, MemoryRouter, RouterProvider } from 'react-router-dom'
import { expect, test } from 'vitest'
import AccountHome from '../pages/AccountHome'

test('ketiga kartu menampilkan panah kanan setelah Selengkapnya', () => {
  render(<MemoryRouter><AccountHome /></MemoryRouter>)
  const labels = screen.getAllByText('Selengkapnya')
  expect(labels).toHaveLength(3)
  for (const label of labels) expect(label.textContent).toBe('Selengkapnya \u2192')
})

test.each([
  [/Lihat harga sampah/i, '/info-harga'],
  [/Cek jadwal layanan/i, '/jadwal-layanan'],
  [/Kenali jenis & harganya/i, '/info-harga'],
  [/Sesuaikan jadwalmu/i, '/jadwal-layanan'],
  [/Pantau hasil setoran/i, '/akun/saldo-riwayat'],
  [/Baca panduan lengkap/i, '/info-harga'],
])('klik tautan beranda nasabah %s membuka %s', async (name, destination) => {
  const router = createMemoryRouter([
    { path: '/akun', element: <AccountHome /> },
    { path: destination, element: <h1>Halaman tujuan</h1> },
  ], { initialEntries: ['/akun'] })
  render(<RouterProvider router={router} />)
  fireEvent.click(screen.getByRole('link', { name }))
  expect(await screen.findByText('Halaman tujuan')).toBeVisible()
  expect(router.state.location.pathname).toBe(destination)
})
