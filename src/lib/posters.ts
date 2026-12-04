// The pictures room cards show while their 3D view is built, kept in the
// browser, one per room card, replaced each time the view comes in.

const DB = 'sims-posters'
const STORE = 'posters'

let db: Promise<IDBDatabase | null> | null = null
function database(): Promise<IDBDatabase | null> {
  db ??= new Promise(resolve => {
    try {
      if (typeof indexedDB === 'undefined') return resolve(null)
      const req = indexedDB.open(DB, 1)
      req.onupgradeneeded = () => req.result.createObjectStore(STORE)
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => resolve(null)
      req.onblocked = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
  return db
}

export async function readPoster(key: string): Promise<Blob | null> {
  const store = await database()
  if (!store) return null
  return new Promise(resolve => {
    try {
      const req = store.transaction(STORE).objectStore(STORE).get(key)
      req.onsuccess = () => resolve(req.result instanceof Blob ? req.result : null)
      req.onerror = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
}

export async function keepPoster(key: string, picture: Blob) {
  const store = await database()
  if (!store) return
  try {
    store.transaction(STORE, 'readwrite').objectStore(STORE).put(picture, key)
  } catch {
    // Full, or private browsing: the next open simply waits for the view.
  }
}
