import type { MdFileHandle } from './fileio'

/**
 * 最近文件列表：File System Access 句柄可以直接存进 IndexedDB
 * （结构化克隆），下次启动无需重新选择文件；
 * 桌面端的句柄带函数不可克隆，改存绝对路径。
 */

const DB_NAME = 'md-editor'
const STORE = 'recents'
const MAX = 8

export interface RecentEntry {
  /** 桌面端为绝对路径，浏览器端为文件名 */
  id: string
  name: string
  /** 浏览器端文件句柄（File System Access） */
  handle?: MdFileHandle
  /** 桌面端绝对路径（Tauri） */
  path?: string
  ts: number
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: 'id' })
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function tx(mode: IDBTransactionMode): Promise<IDBObjectStore> {
  const db = await openDb()
  return db.transaction(STORE, mode).objectStore(STORE)
}

function asPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

export async function pushRecent(handle: MdFileHandle): Promise<void> {
  try {
    const store = await tx('readwrite')
    if (handle.path) {
      const id = handle.path
      await asPromise(store.put({ id, name: handle.name, path: handle.path, ts: Date.now() }))
    } else {
      const id = handle.name
      await asPromise(store.put({ id, name: handle.name, handle, ts: Date.now() }))
    }
    // 超出上限的旧条目按时间淘汰
    const all = (await asPromise(store.getAll())) as RecentEntry[]
    const stale = all.sort((a, b) => b.ts - a.ts).slice(MAX)
    for (const s of stale) await asPromise(store.delete(s.id))
  } catch {
    // IndexedDB 不可用（隐私模式等）——静默降级
  }
}

export async function getRecents(): Promise<RecentEntry[]> {
  try {
    const store = await tx('readonly')
    const all = (await asPromise(store.getAll())) as RecentEntry[]
    return all.sort((a, b) => b.ts - a.ts).slice(0, MAX)
  } catch {
    return []
  }
}

export async function removeRecent(id: string): Promise<void> {
  try {
    const store = await tx('readwrite')
    await asPromise(store.delete(id))
  } catch {
    // ignore
  }
}
