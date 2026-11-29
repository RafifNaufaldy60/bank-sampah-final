// Only public endpoint bodies belong here. Never retain Axios configs or headers.
const entries = new Map()
const ttl = { catalog: 300_000, price: 60_000, services: 600_000, schedules: 15_000 }

export function invalidatePublicReads(group) {
  for (const [key, entry] of entries) {
    if (!group || entry.group === group) {
      entries.delete(key)
      entry.controller.abort()
    }
  }
}

export async function publicRead(group, key, signal, load) {
  signal.throwIfAborted()
  const id = JSON.stringify([group, key])
  let entry = entries.get(id)
  if (entry?.expires > Date.now()) return entry.value
  if (!entry || entry.expires) {
    for (const [oldKey, old] of entries) {
      if (old.expires && (old.expires <= Date.now() || entries.size >= 100)) entries.delete(oldKey)
    }
    const controller = new AbortController()
    entry = { group, controller, readers: 0 }
    entries.set(id, entry)
    entry.promise = Promise.resolve().then(async () => {
      controller.signal.throwIfAborted()
      const value = await load(controller.signal)
      controller.signal.throwIfAborted()
      entry.value = value
      entry.expires = Date.now() + ttl[group]
      return value
    }).catch(error => {
      if (entries.get(id) === entry) entries.delete(id)
      throw error
    })
  }
  entry.readers++
  let abort
  try {
    const canceled = new Promise((_, reject) => {
      abort = () => reject(signal.reason)
      signal.addEventListener('abort', abort, { once: true })
    })
    return await Promise.race([entry.promise, canceled])
  } finally {
    signal.removeEventListener('abort', abort)
    if (--entry.readers === 0 && !entry.expires && entries.get(id) === entry) {
      entries.delete(id)
      entry.controller.abort()
    }
  }
}
