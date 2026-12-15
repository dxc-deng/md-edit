import { MdEditor, getOutline, setImageSrcResolver, type Heading } from './editor-core'
import {
  openFileViaPicker,
  openFileAtPath,
  saveFileAs,
  saveToHandle,
  pickDroppedFile,
  saveImageBlob,
  dirName,
  joinPath,
  type MdFileHandle,
} from './fileio'
import {
  isTauri,
  initialFile,
  onOpenFile,
  setWindowTitle,
  onWindowCloseRequested,
  assetUrl,
} from './desktop'
import { buildExportHtml, exportHtmlFile, printPdf } from './export'
import { pushRecent, getRecents, removeRecent, type RecentEntry } from './recent'
import { WELCOME_DOC } from './welcome'
import './styles/app.css'

function $(id: string): HTMLElement {
  const el = document.getElementById(id)
  if (!el) throw new Error(`missing #${id}`)
  return el
}

const editorHost = $('editor-host')
const fileTitle = $('file-title')
const saveDot = $('save-dot')
const outlineEl = $('outline')
const sidebar = $('sidebar')
const statWords = $('stat-words')
const statChars = $('stat-chars')
const statCursor = $('stat-cursor')
const statSavedText = $('stat-saved-text')

const DRAFT_KEY = 'md-editor:draft'
const THEME_KEY = 'md-editor:theme'

let fileHandle: MdFileHandle | null = null
let fileName = '未命名.md'
let dirty = false

// 桌面端：相对图片路径（如 assets/xxx.png）相对当前文档目录解析，
// 再转成 WebView 可加载的 asset 协议 URL。
if (isTauri()) {
  setImageSrcResolver((src) => {
    const isAbs = /^(?:[A-Za-z]:[\\/]|[\\/])/.test(src)
    if (!isAbs && /^[a-z][a-z0-9+.-]*:/i.test(src)) return src // data: / http: / https: / blob: …
    const baseDir = fileHandle?.path ? dirName(fileHandle.path) : ''
    const abs = isAbs ? src : joinPath(baseDir, src)
    return assetUrl(abs)
  })
}

// ---------- theme ----------

function isDark(): boolean {
  return localStorage.getItem(THEME_KEY) === 'dark'
}

function applyTheme(): void {
  // 主题类挂在 <html> 上：body 需要 :root 作用域里的令牌。
  document.documentElement.classList.toggle('theme-dark', isDark())
}

applyTheme()

// ---------- editor ----------

function loadDraft(): string | null {
  try {
    const raw = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? 'null')
    return typeof raw?.text === 'string' ? raw.text : null
  } catch {
    return null
  }
}

function countWords(text: string): number {
  const cjk = (text.match(/[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g) || []).length
  const latin = (text.match(/[A-Za-z0-9]+/g) || []).length
  return cjk + latin
}

let editor: MdEditor
try {
  editor = new MdEditor(editorHost, {
    doc: loadDraft() ?? WELCOME_DOC,
    placeholder: '开始输入 Markdown…',
    onChange: (text) => {
      markDirty()
      updateStats(text)
      scheduleDraft(text)
      scheduleOutline()
      scheduleAutosave(text)
    },
    onCursor: (pos) => {
      const line = editor.view.state.doc.lineAt(pos)
      statCursor.textContent = `行 ${line.number} · 列 ${pos - line.from + 1}`
    },
  })
} catch (err) {
  const pre = document.createElement('pre')
  pre.id = 'init-error'
  pre.textContent = String((err as Error)?.stack || err)
  document.body.appendChild(pre)
  throw err
}

// Debug/automation hook (also used by browser-based tests).
;(window as unknown as { __mdEditor: MdEditor }).__mdEditor = editor
;(window as unknown as Record<string, unknown>).__mdBuildExport = () =>
  buildExportHtml(fileName, editor.getMarkdown())

// ---------- 图片粘贴 / 拖入本地化 ----------

async function insertImageFile(file: File): Promise<void> {
  const uri = await saveImageBlob(file, fileHandle)
  const alt = file.name.replace(/\.[a-z0-9]+$/i, '') || '图片'
  const insert = `![${alt}](${uri})`
  const sel = editor.view.state.selection.main
  editor.view.dispatch({
    changes: { from: sel.from, to: sel.to, insert },
    selection: { anchor: sel.from + insert.length },
    scrollIntoView: true,
  })
}

editor.view.dom.addEventListener('paste', (e) => {
  const items = (e as ClipboardEvent).clipboardData?.items
  if (!items) return
  const img = Array.from(items).find((i) => i.type.startsWith('image/'))
  if (!img) return // 文本粘贴走默认路径
  const file = img.getAsFile()
  if (!file) return
  e.preventDefault()
  void insertImageFile(file)
})

// ---------- 大纲跟随滚动 ----------

let scrollRaf = 0
editor.view.scrollDOM.addEventListener(
  'scroll',
  () => {
    cancelAnimationFrame(scrollRaf)
    scrollRaf = requestAnimationFrame(syncOutlineFromScroll)
  },
  { passive: true },
)

// ---------- chrome state ----------

function refreshTitle(): void {
  fileTitle.textContent = fileName
  fileTitle.setAttribute('title', fileName)
  saveDot.hidden = !dirty
  if (isTauri()) {
    void setWindowTitle(`${dirty ? '• ' : ''}${fileName} — md-edit`).catch(() => {})
  }
}

function markDirty(): void {
  dirty = true
  refreshTitle()
  statSavedText.textContent = '未保存'
}

function markSaved(): void {
  dirty = false
  refreshTitle()
  const now = new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
  statSavedText.textContent = `已保存 ${now}`
}

function updateStats(text: string): void {
  statWords.textContent = `${countWords(text).toLocaleString()} 字`
  statChars.textContent = `${text.length.toLocaleString()} 字符`
}

function updateCursor(pos: number): void {
  const line = editor.view.state.doc.lineAt(pos)
  statCursor.textContent = `行 ${line.number} · 列 ${pos - line.from + 1}`
}

// ---------- outline ----------

let lastHeadings: Heading[] = []

function renderOutline(): void {
  lastHeadings = getOutline(editor.view.state)
  outlineEl.innerHTML = ''
  if (!lastHeadings.length) {
    outlineEl.textContent = '（暂无标题）'
    outlineEl.classList.add('empty')
    syncOutlineFromScroll()
    return
  }
  outlineEl.classList.remove('empty')
  for (const h of lastHeadings) {
    const item = document.createElement('button')
    item.type = 'button'
    item.className = `toc-item lvl-${h.level}`
    item.textContent = h.text || '（空标题）'
    item.addEventListener('click', () => {
      editor.view.dispatch({ selection: { anchor: h.from }, scrollIntoView: true })
      editor.focus()
    })
    outlineEl.appendChild(item)
  }
  syncOutlineFromScroll()
}

/** 大纲当前项跟随视口顶部（滚动 / 跳转后由 scroll 事件驱动刷新）。 */
function syncOutlineFromScroll(): void {
  const first = editor.view.visibleRanges[0]?.from ?? 0
  let current = -1
  for (let i = 0; i < lastHeadings.length; i++) {
    if (lastHeadings[i].from <= first) current = i
  }
  Array.from(outlineEl.children).forEach((el, i) => {
    el.setAttribute('aria-current', i === current ? 'true' : 'false')
  })
}

let outlineTimer: number | undefined
function scheduleOutline(): void {
  clearTimeout(outlineTimer)
  outlineTimer = window.setTimeout(renderOutline, 250)
}
renderOutline()

// ---------- draft & autosave ----------

let draftTimer: number | undefined
function scheduleDraft(text: string): void {
  clearTimeout(draftTimer)
  draftTimer = window.setTimeout(() => {
    localStorage.setItem(DRAFT_KEY, JSON.stringify({ name: fileName, text }))
  }, 600)
}

let autosaveTimer: number | undefined
function scheduleAutosave(text: string): void {
  if (!fileHandle) return
  clearTimeout(autosaveTimer)
  autosaveTimer = window.setTimeout(async () => {
    if (!fileHandle) return
    try {
      await saveToHandle(fileHandle, text)
      markSaved()
    } catch {
      // permission revoked etc. — keep the dirty dot
    }
  }, 800)
}

// ---------- title ----------

function refreshAll(): void {
  refreshTitle()
  updateStats(editor.getMarkdown())
  updateCursor(editor.view.state.selection.main.head)
  renderOutline()
}

// ---------- file actions ----------

function loadOpened(opened: { name: string; text: string; handle: MdFileHandle | null }): void {
  fileHandle = opened.handle
  fileName = opened.name
  editor.setMarkdown(opened.text)
  dirty = false
  refreshAll()
  if (opened.handle) void pushRecent(opened.handle).then(renderRecentMenu)
}

async function openFile(): Promise<void> {
  const opened = await openFileViaPicker()
  if (opened) loadOpened(opened)
}

async function save(): Promise<void> {
  const text = editor.getMarkdown()
  if (fileHandle) {
    try {
      await saveToHandle(fileHandle, text)
      markSaved()
    } catch {
      await saveAs()
    }
  } else {
    await saveAs()
  }
}

async function saveAs(): Promise<void> {
  const handle = await saveFileAs(fileName, editor.getMarkdown())
  if (handle) {
    fileHandle = handle
    fileName = handle.name
    dirty = false
    markSaved()
    void pushRecent(handle).then(renderRecentMenu)
  }
}

function newFile(): void {
  editor.setMarkdown('')
  fileHandle = null
  fileName = '未命名.md'
  dirty = false
  refreshAll()
  editor.focus()
}

function toggleSource(): void {
  const on = editor.toggleSourceMode()
  $('btn-source').setAttribute('aria-pressed', on ? 'true' : 'false')
}

function toggleTheme(): void {
  localStorage.setItem(THEME_KEY, isDark() ? 'light' : 'dark')
  applyTheme()
}

function toggleSidebar(): void {
  const hidden = sidebar.classList.toggle('hidden')
  $('btn-outline').setAttribute('aria-pressed', hidden ? 'false' : 'true')
}

// ---------- export menu / 最近文件 ----------

const exportWrap = document.querySelector('.export-wrap') as HTMLElement
const exportBtn = $('btn-export')
const openWrap = $('open-wrap') as HTMLElement
const openBtn = $('btn-open')

function setMenu(wrap: HTMLElement, btn: HTMLElement, open: boolean): void {
  wrap.classList.toggle('open', open)
  btn.setAttribute('aria-expanded', open ? 'true' : 'false')
}

function closeMenus(): void {
  setMenu(exportWrap, exportBtn, false)
  setMenu(openWrap, openBtn, false)
}

exportBtn.addEventListener('click', () => {
  const open = !exportWrap.classList.contains('open')
  closeMenus()
  setMenu(exportWrap, exportBtn, open)
})

$('menu-export-html').addEventListener('click', () => {
  closeMenus()
  void exportHtmlFile(fileName, editor.getMarkdown())
})

$('menu-export-pdf').addEventListener('click', () => {
  closeMenus()
  void printPdf(fileName, editor.getMarkdown())
})

// 最近文件
async function renderRecentMenu(): Promise<void> {
  const list = $('recent-list')
  const recents = await getRecents()
  list.innerHTML = ''
  if (!recents.length) {
    const empty = document.createElement('div')
    empty.className = 'menu-empty'
    empty.textContent = '暂无最近文件'
    list.append(empty)
    return
  }
  for (const entry of recents) {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'menu-item recent'
    const name = document.createElement('span')
    name.className = 'r-name'
    name.textContent = entry.name
    const time = document.createElement('span')
    time.className = 'r-time'
    time.textContent = new Date(entry.ts).toLocaleDateString('zh-CN')
    btn.append(name, time)
    btn.addEventListener('click', () => {
      closeMenus()
      void openRecent(entry)
    })
    list.append(btn)
  }
}

async function openRecent(entry: RecentEntry): Promise<void> {
  try {
    if (entry.path) {
      loadOpened(await openFileAtPath(entry.path))
      return
    }
    if (!entry.handle) throw new Error('empty recent entry')
    const file = await entry.handle.getFile()
    loadOpened({ name: file.name, text: await file.text(), handle: entry.handle })
  } catch {
    // 文件被移动/删除：移除失效条目
    await removeRecent(entry.id)
    await renderRecentMenu()
  }
}

openBtn.addEventListener('click', () => {
  const open = !openWrap.classList.contains('open')
  closeMenus()
  setMenu(openWrap, openBtn, open)
  if (open) void renderRecentMenu()
})

$('menu-open-picker').addEventListener('click', () => {
  closeMenus()
  void openFile()
})

document.addEventListener('click', (e) => {
  const target = e.target as Node
  if (!exportWrap.contains(target)) setMenu(exportWrap, exportBtn, false)
  if (!openWrap.contains(target)) setMenu(openWrap, openBtn, false)
})

void renderRecentMenu()

// ---------- wiring ----------

$('btn-new').addEventListener('click', newFile)
$('btn-open').addEventListener('click', () => void openFile())
$('btn-save').addEventListener('click', () => void save())
$('btn-source').addEventListener('click', toggleSource)
$('btn-outline').addEventListener('click', toggleSidebar)
$('btn-theme').addEventListener('click', toggleTheme)

window.addEventListener('keydown', (e) => {
  const mod = e.ctrlKey || e.metaKey
  if (!mod) return
  if (e.key.toLowerCase() === 's' && e.shiftKey) {
    e.preventDefault()
    void saveAs()
  } else if (e.key.toLowerCase() === 's') {
    e.preventDefault()
    void save()
  } else if (e.key.toLowerCase() === 'o') {
    e.preventDefault()
    void openFile()
  } else if (e.key === '/') {
    e.preventDefault()
    toggleSource()
  } else if (e.key.toLowerCase() === 'n' && e.altKey) {
    e.preventDefault()
    newFile()
  } else if (e.key.toLowerCase() === 'e') {
    e.preventDefault()
    const open = !exportWrap.classList.contains('open')
    closeMenus()
    setMenu(exportWrap, exportBtn, open)
  } else if (e.key === 'Escape') {
    closeMenus()
  }
})

window.addEventListener('dragover', (e) => e.preventDefault())
window.addEventListener('drop', (e) => {
  e.preventDefault()
  if (!e.dataTransfer) return
  // 图片拖入 → 插入引用；其他文件 → 作为文档打开
  const imgFile = Array.from(e.dataTransfer.files).find((f) => f.type.startsWith('image/'))
  if (imgFile) {
    void insertImageFile(imgFile)
    return
  }
  void pickDroppedFile(e.dataTransfer).then((opened) => {
    if (opened) loadOpened(opened)
  })
})

window.addEventListener('beforeunload', (e) => {
  if (dirty && !fileHandle) {
    e.preventDefault()
    e.returnValue = ''
  }
})

// ---------- 桌面端集成 ----------

async function openPathFromDesktop(path: string): Promise<void> {
  try {
    loadOpened(await openFileAtPath(path))
  } catch (e) {
    console.error('[md-edit] open file failed:', e)
    window.alert(`无法打开文件：\n${path}\n\n${String((e as Error)?.message ?? e)}`)
  }
}

async function initDesktop(): Promise<void> {
  try {
    // 先挂监听再查初始参数，避免第二个实例的通知与启动参数竞争。
    await onOpenFile((path) => void openPathFromDesktop(path))
    await onWindowCloseRequested(() => {
      if (!dirty) return true
      return window.confirm('当前文档有未保存的修改，确定要关闭吗？')
    })
    const initial = await initialFile()
    if (initial) await openPathFromDesktop(initial)
  } catch (e) {
    console.error('[md-edit] desktop init failed:', e)
  }
}

refreshAll()
editor.focus()
if (isTauri()) void initDesktop()
