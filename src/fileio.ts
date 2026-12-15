/**
 * Local file IO.
 *
 * 桌面端（Tauri）走原生对话框 + Rust 文件命令，句柄里带绝对路径；
 * 纯浏览器环境使用 File System Access API，否则降级为 file-input + download。
 */

import {
  isTauri,
  pickOpenPath,
  pickSavePath,
  readTextFile,
  writeTextFile,
  writeBinaryFile,
} from './desktop'

export interface MdFileHandle {
  name: string
  /** 仅桌面端句柄携带：文件绝对路径 */
  path?: string
  getFile(): Promise<File>
  createWritable(): Promise<{
    write(data: string): Promise<void>
    close(): Promise<void>
  }>
}

export interface OpenedFile {
  name: string
  text: string
  handle: MdFileHandle | null
}

const MARKDOWN_ACCEPT = {
  'text/markdown': ['.md', '.markdown', '.mdx', '.txt'],
}

function fsWindow(): any {
  return window as any
}

function supportsFsApi(): boolean {
  return typeof fsWindow().showOpenFilePicker === 'function'
}

export function fileBaseName(path: string): string {
  const parts = path.split(/[\\/]/)
  return parts[parts.length - 1] || path
}

export function dirName(path: string): string {
  const idx = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
  return idx >= 0 ? path.slice(0, idx) : ''
}

export function joinPath(dir: string, rel: string): string {
  return dir ? `${dir}/${rel}` : rel
}

/** 把桌面端绝对路径包装成与浏览器端同形的文件句柄。 */
export function tauriFileHandle(path: string): MdFileHandle {
  const name = fileBaseName(path)
  return {
    name,
    path,
    async getFile() {
      const text = await readTextFile(path)
      return new File([text], name, { type: 'text/markdown' })
    },
    async createWritable() {
      let buf = ''
      return {
        async write(data: string) {
          buf = data
        },
        async close() {
          await writeTextFile(path, buf)
        },
      }
    },
  }
}

/** 按绝对路径打开文件（桌面端）。 */
export async function openFileAtPath(path: string): Promise<OpenedFile> {
  const text = await readTextFile(path)
  return { name: fileBaseName(path), text, handle: tauriFileHandle(path) }
}

export async function openFileViaPicker(): Promise<OpenedFile | null> {
  if (isTauri()) {
    try {
      const path = await pickOpenPath()
      if (!path) return null
      return await openFileAtPath(path)
    } catch (e) {
      console.error('[md-edit] open failed:', e)
      return null
    }
  }
  if (!supportsFsApi()) return openViaInput()
  try {
    const [handle] = await fsWindow().showOpenFilePicker({
      types: [{ description: 'Markdown', accept: MARKDOWN_ACCEPT }],
    })
    const file: File = await handle.getFile()
    return { name: file.name, text: await file.text(), handle }
  } catch {
    return null // user cancelled
  }
}

function openViaInput(): Promise<OpenedFile | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = '.md,.markdown,.mdx,.txt'
    input.onchange = async () => {
      const file = input.files?.[0]
      resolve(file ? { name: file.name, text: await file.text(), handle: null } : null)
    }
    // 'cancel' fires on recent Chromium; harmless elsewhere.
    input.addEventListener('cancel', () => resolve(null))
    input.click()
  })
}

export async function saveToHandle(handle: MdFileHandle, text: string): Promise<void> {
  if (handle.path) {
    await writeTextFile(handle.path, text)
    return
  }
  const writable = await handle.createWritable()
  await writable.write(text)
  await writable.close()
}

export async function saveFileAs(name: string, text: string): Promise<MdFileHandle | null> {
  if (isTauri()) {
    try {
      let path = await pickSavePath(name)
      if (!path) return null
      if (!/\.[^\\/]+$/.test(fileBaseName(path))) path += '.md'
      await writeTextFile(path, text)
      return tauriFileHandle(path)
    } catch (e) {
      console.error('[md-edit] save failed:', e)
      return null
    }
  }
  if (!supportsFsApi()) {
    downloadFile(name, 'text/markdown;charset=utf-8', text)
    return null
  }
  try {
    const handle = await fsWindow().showSaveFilePicker({
      suggestedName: name,
      types: [{ description: 'Markdown', accept: { 'text/markdown': ['.md'] } }],
    })
    await saveToHandle(handle, text)
    return handle
  } catch {
    return null // user cancelled
  }
}

export function downloadFile(name: string, mime: string, content: string): void {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** Handle a drop event's files, preferring a real filesystem handle. */
export async function pickDroppedFile(dt: DataTransfer): Promise<OpenedFile | null> {
  const item = Array.from(dt.items).find((i) => i.kind === 'file')
  if (!item) return null
  const anyItem = item as any
  if (!isTauri() && typeof anyItem.getAsFileSystemHandle === 'function') {
    try {
      const handle = await anyItem.getAsFileSystemHandle()
      if (handle && handle.kind === 'file') {
        const file: File = await handle.getFile()
        return { name: file.name, text: await file.text(), handle }
      }
    } catch {
      // fall through to plain File
    }
  }
  const file = item.getAsFile()
  return file ? { name: file.name, text: await file.text(), handle: null } : null
}

function imageName(blob: Blob): string {
  const ext = (blob.type.split('/')[1] || 'png').replace('jpeg', 'jpg').replace('svg+xml', 'svg')
  const d = new Date()
  const pad = (n: number, w = 2) => String(n).padStart(w, '0')
  const stamp =
    `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}` +
    `-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}-${pad(d.getMilliseconds(), 3)}`
  return `image-${stamp}.${ext}`
}

/**
 * 保存粘贴/拖入的图片，返回插入文档用的 URI。
 * 桌面端 / 支持 getParent 的浏览器写入文档同目录的 assets/；
 * 否则回退为 base64 data URI（文档自包含，处处可用）。
 */
export async function saveImageBlob(blob: Blob, docHandle: MdFileHandle | null): Promise<string> {
  const name = imageName(blob)

  if (docHandle?.path) {
    try {
      const target = joinPath(dirName(docHandle.path), `assets/${name}`)
      const bytes = new Uint8Array(await blob.arrayBuffer())
      await writeBinaryFile(target, bytes)
      return `assets/${name}`
    } catch {
      // 权限不足等 → 回退 data URI
    }
  }

  // Chromium 新版本支持从文件句柄取父目录
  const parent = await (docHandle as any)?.getParent?.()
  if (parent && typeof parent.getDirectoryHandle === 'function') {
    try {
      const assets = await parent.getDirectoryHandle('assets', { create: true })
      const fh = await assets.getFileHandle(name, { create: true })
      await saveToHandle(fh as MdFileHandle, await blob.arrayBuffer() as unknown as string)
      return `assets/${name}`
    } catch {
      // 权限不足等 → 回退 data URI
    }
  }
  return await blobToDataUri(blob)
}

function blobToDataUri(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}
