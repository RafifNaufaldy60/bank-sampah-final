import { expect, test, vi } from 'vitest'
import { invalidatePublicReads, publicRead } from '../services/publicReads'
import { session } from '../services/api'

test('parallel readers share work, surviving reader and warm revisits reuse the result', async () => {
  const delayed = Promise.withResolvers()
  const load = vi.fn(() => delayed.promise)
  const a = new AbortController(), b = new AbortController()
  const abandoned = publicRead('price', [1, '2026-11-01'], a.signal, load)
  const next = publicRead('price', [1, '2026-11-01'], b.signal, load)
  a.abort()
  await expect(abandoned).rejects.toMatchObject({ name: 'AbortError' })
  expect(load.mock.calls[0][0].aborted).toBe(false)
  delayed.resolve('1000')
  expect(await next).toBe('1000')
  expect(await publicRead('price', [1, '2026-11-01'], b.signal, load)).toBe('1000')
  expect(load).toHaveBeenCalledTimes(1)
})

test('week, mutation and TTL each select the right snapshot', async () => {
  vi.useFakeTimers()
  const load = vi.fn().mockResolvedValueOnce('week A').mockResolvedValueOnce('week B')
    .mockResolvedValueOnce('edited').mockResolvedValueOnce('remote edit')
  const read = key => publicRead('schedules', key, new AbortController().signal, load)
  expect(await read('A')).toBe('week A')
  expect(await read('B')).toBe('week B')
  invalidatePublicReads('schedules')
  expect(await read('A')).toBe('edited')
  vi.advanceTimersByTime(15001)
  expect(await read('A')).toBe('remote edit')
})

test('logout and account change discard the previous response even when transport ignores abort', async () => {
  const old = Promise.withResolvers()
  let transport
  const read = fn => publicRead('catalog', 'catalog', new AbortController().signal, fn)
  const pending = read(signal => { transport = signal; return old.promise })
  await Promise.resolve()
  session.clear()
  expect(transport.aborted).toBe(true)
  session.write({ token: 'fixture-b' })
  expect(await read(() => 'B')).toBe('B')
  old.resolve('A')
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  expect(await read(() => 'unexpected')).toBe('B')
})
