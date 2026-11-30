/**
 * Local file IO.
 *
 * On Chromium-based browsers we use the File System Access API so the editor
 * keeps a live handle and can autosave. Elsewhere we degrade gracefully to
 * file-input open + download save.
 */

export interface MdFileHandle {
  name: string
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

export async function openFileViaPicker(): Promise<OpenedFile | null> {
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
  const writable = await handle.createWritable()
  await writable.write(text)
  await writable.close()
}

export async function saveFileAs(name: string, text: string): Promise<MdFileHandle | null> {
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
  if (typeof anyItem.getAsFileSystemHandle === 'function') {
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

/**
 * 保存粘贴/拖入的图片，返回插入文档用的 URI。
 * 优先写入文档同目录的 assets/（需要浏览器支持 getParent），
 * 否则回退为 base64 data URI（文档自包含，处处可用）。
 */
export async function saveImageBlob(blob: Blob, docHandle: MdFileHandle | null): Promise<string> {
  const ext = (blob.type.split('/')[1] || 'png').replace('jpeg', 'jpg').replace('svg+xml', 'svg')
  const stamp = new Date()
    .toLocaleString('sv-SE', { hour12: false })
    .replace(/[-: ]/g, (c) => (c === '-' ? '' : c === ':' ? '' : ''))
    .slice(0, 14)
  const name = `image-${stamp}.${ext}`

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
