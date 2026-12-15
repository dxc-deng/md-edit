import { undo, redo } from '@codemirror/commands'
import { openSearchPanel } from '@codemirror/search'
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
  openUrlExternal,
  checkUpdater,
  relaunchApp,
  type UpdaterUpdate,
  closeWindow,
  pandocInfo,
} from './desktop'
import { PANDOC_EXPORT_FORMATS, exportWithPandoc, pickPandocImport } from './pandoc'
import { MenuBar, type MenuDef } from './menuBar'
import { buildExportHtml, exportHtmlFile, printPdf } from './export'
import { CommandPalette, type Command } from './commandPalette'
import {
  applyHeading,
  applyLinePrefix,
  insertCodeBlock,
  insertMathBlock,
  insertRule,
  insertTable,
  wrapInline,
} from './format'
import {
  applySettings,
  applyTheme,
  getSettings,
  openSettingsPanel,
  openShortcutsPanel,
  toggleTheme,
} from './settings'
import { pushRecent, getRecents, removeRecent, type RecentEntry } from './recent'
import { checkForUpdates } from './update'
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
const tabbarEl = $('tabbar')

const DRAFT_KEY = 'md-editor:draft'

interface TabState {
  id: string
  handle: MdFileHandle | null
  name: string
  text: string
  dirty: boolean
  anchor: number
  head: number
  scrollTop: number
}

let tabs: TabState[] = []
let activeTabId = ''
let tabSeq = 0
let loadingTab = false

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

// ---------- theme & settings ----------

applyTheme()
applySettings()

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

function openExternalLink(url: string): void {
  const href = url.trim()
  if (!/^(https?:|mailto:|tel:)/i.test(href)) return
  if (isTauri()) {
    void openUrlExternal(href).catch((e) => console.error('[md-edit] open url failed:', e))
  } else {
    window.open(href, '_blank', 'noopener,noreferrer')
  }
}

let editor: MdEditor
try {
  editor = new MdEditor(editorHost, {
    doc: loadDraft() ?? WELCOME_DOC,
    placeholder: '开始输入 Markdown…',
    onOpenLink: openExternalLink,
    onChange: (text) => {
      if (loadingTab) return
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

// 拼写检查设置（即时生效）
editor.view.contentDOM.spellcheck = getSettings().spellcheck
document.addEventListener('md-settings-change', () => {
  editor.view.contentDOM.spellcheck = getSettings().spellcheck
})

// ---------- 轻提示（导出等操作反馈） ----------

let toastEl: HTMLElement | null = null
let toastTimer: number | undefined
function showToast(message: string, duration = 2800): void {
  if (!toastEl) {
    toastEl = document.createElement('div')
    toastEl.className = 'md-toast'
    toastEl.setAttribute('role', 'status')
    document.body.appendChild(toastEl)
  }
  toastEl.textContent = message
  toastEl.classList.add('show')
  clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => toastEl?.classList.remove('show'), duration)
}

function exportHtmlWithFeedback(): void {
  const name = fileName
  void exportHtmlFile(name, editor.getMarkdown())
    .then((saved) => {
      if (saved) showToast(`已导出 HTML：${saved}`)
    })
    .catch((e) => {
      console.error('[md-edit] export html failed:', e)
      showToast('导出 HTML 失败')
    })
}

function exportPdfWithFeedback(): void {
  const name = fileName
  void printPdf(name, editor.getMarkdown())
    .then((result) => {
      if (!result) return
      if (result.kind === 'pdf') {
        showToast(`已导出 PDF：${result.path}`, 3600)
      } else {
        showToast('已生成打印页并在默认浏览器打开，可在打印对话框中另存为 PDF', 3600)
      }
    })
    .catch((e) => {
      console.error('[md-edit] export pdf failed:', e)
      showToast('导出 PDF 失败')
    })
}

// ---------- Pandoc 文档转换 ----------

async function ensurePandoc(): Promise<boolean> {
  try {
    const info = await pandocInfo()
    if (info.available) return true
  } catch (e) {
    console.warn('[md-edit] pandoc check failed:', e)
  }
  window.alert(
    '未检测到 Pandoc。\n\n请先安装 Pandoc（https://pandoc.org/installing.html），安装后重试。',
  )
  return false
}

async function exportPandocWithFeedback(formatId: string): Promise<void> {
  if (!isTauri()) {
    window.alert('Pandoc 转换仅在桌面端可用。')
    return
  }
  if (!(await ensurePandoc())) return
  try {
    const base = fileName.replace(/\.(md|markdown|mdx|txt)$/i, '') || 'document'
    const saved = await exportWithPandoc(editor.getMarkdown(), base, formatId, base)
    if (saved) showToast(`已导出：${saved}`)
  } catch (e) {
    console.error('[md-edit] pandoc export failed:', e)
    window.alert(`Pandoc 导出失败：${String((e as Error)?.message ?? e)}`)
  }
}

async function importPandocWithFeedback(): Promise<void> {
  if (!isTauri()) {
    window.alert('Pandoc 转换仅在桌面端可用。')
    return
  }
  if (!(await ensurePandoc())) return
  try {
    const imported = await pickPandocImport()
    if (!imported) return
    snapshotActiveTab()
    const tab: TabState = {
      id: `tab-${++tabSeq}`,
      handle: null,
      name: imported.name,
      text: imported.text,
      dirty: true,
      anchor: 0,
      head: 0,
      scrollTop: 0,
    }
    tabs.push(tab)
    applyActiveTab(tab)
    markDirty()
    showToast(`已导入并转换为 Markdown：${imported.name}`, 3200)
  } catch (e) {
    console.error('[md-edit] pandoc import failed:', e)
    window.alert(`Pandoc 导入失败：${String((e as Error)?.message ?? e)}`)
  }
}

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
  syncActiveTabMeta()
  refreshTitle()
  renderTabs()
  statSavedText.textContent = '未保存'
}

function markSaved(): void {
  dirty = false
  syncActiveTabMeta()
  refreshTitle()
  renderTabs()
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
  if (!getSettings().autosave) return
  const targetHandle = fileHandle
  const targetTabId = activeTabId
  clearTimeout(autosaveTimer)
  autosaveTimer = window.setTimeout(async () => {
    if (!getSettings().autosave) return
    try {
      await saveToHandle(targetHandle, text)
      if (targetTabId === activeTabId) {
        markSaved()
      } else {
        const tab = tabs.find((t) => t.id === targetTabId)
        if (tab) {
          tab.dirty = false
          renderTabs()
        }
      }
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

// ---------- 多文件标签页 ----------

function syncActiveTabMeta(): void {
  const tab = tabs.find((t) => t.id === activeTabId)
  if (!tab) return
  tab.handle = fileHandle
  tab.name = fileName
  tab.dirty = dirty
}

function snapshotActiveTab(): void {
  const tab = tabs.find((t) => t.id === activeTabId)
  if (!tab) return
  tab.text = editor.getMarkdown()
  tab.handle = fileHandle
  tab.name = fileName
  tab.dirty = dirty
  const sel = editor.view.state.selection.main
  tab.anchor = sel.anchor
  tab.head = sel.head
  tab.scrollTop = editor.view.scrollDOM.scrollTop
}

function applyActiveTab(tab: TabState): void {
  activeTabId = tab.id
  fileHandle = tab.handle
  fileName = tab.name
  dirty = tab.dirty
  const prevLoading = loadingTab
  loadingTab = true
  editor.setMarkdown(tab.text)
  const docLen = editor.view.state.doc.length
  editor.view.dispatch({
    selection: { anchor: Math.min(tab.anchor, docLen), head: Math.min(tab.head, docLen) },
  })
  loadingTab = prevLoading
  refreshAll()
  syncActiveTabMeta()
  statSavedText.textContent = dirty ? '未保存' : fileHandle ? '已保存' : '未保存'
  requestAnimationFrame(() => {
    editor.view.scrollDOM.scrollTop = tab.scrollTop
  })
  renderTabs()
}

function renderTabs(): void {
  tabbarEl.innerHTML = ''
  for (const tab of tabs) {
    const el = document.createElement('div')
    el.className = `tab${tab.id === activeTabId ? ' active' : ''}`
    el.dataset.tabId = tab.id
    el.setAttribute('role', 'tab')
    el.setAttribute('aria-selected', tab.id === activeTabId ? 'true' : 'false')
    el.tabIndex = tab.id === activeTabId ? 0 : -1
    el.title = tab.handle?.path ?? tab.name

    const nameEl = document.createElement('span')
    nameEl.className = 'tab-name'
    nameEl.textContent = tab.name
    el.appendChild(nameEl)

    const dot = document.createElement('span')
    dot.className = 'tab-dirty'
    dot.hidden = !tab.dirty
    dot.setAttribute('aria-label', '未保存')
    el.appendChild(dot)

    const close = document.createElement('button')
    close.type = 'button'
    close.className = 'tab-close'
    close.dataset.closeTab = tab.id
    close.setAttribute('aria-label', `关闭 ${tab.name}`)
    close.title = '关闭标签页'
    close.textContent = '×'
    el.appendChild(close)
    tabbarEl.appendChild(el)
  }
  const add = document.createElement('button')
  add.type = 'button'
  add.className = 'tab-add'
  add.id = 'btn-new-tab'
  add.setAttribute('aria-label', '新建标签页')
  add.title = '新建标签页 (Ctrl+T)'
  add.textContent = '+'
  tabbarEl.appendChild(add)
}

function initTabs(): void {
  const sel = editor.view.state.selection.main
  const tab: TabState = {
    id: `tab-${++tabSeq}`,
    handle: null,
    name: '未命名.md',
    text: editor.getMarkdown(),
    dirty: false,
    anchor: sel.anchor,
    head: sel.head,
    scrollTop: 0,
  }
  tabs.push(tab)
  activeTabId = tab.id
  renderTabs()
}

function newTab(): void {
  snapshotActiveTab()
  const used = new Set(tabs.map((t) => t.name))
  let name = '未命名.md'
  let n = 2
  while (used.has(name)) name = `未命名 ${n++}.md`
  const tab: TabState = {
    id: `tab-${++tabSeq}`,
    handle: null,
    name,
    text: '',
    dirty: false,
    anchor: 0,
    head: 0,
    scrollTop: 0,
  }
  tabs.push(tab)
  applyActiveTab(tab)
  editor.focus()
}

function switchTab(id: string): void {
  if (id === activeTabId) {
    editor.focus()
    return
  }
  const target = tabs.find((t) => t.id === id)
  if (!target) return
  snapshotActiveTab()
  applyActiveTab(target)
  editor.focus()
}

function closeTab(id: string): void {
  const idx = tabs.findIndex((t) => t.id === id)
  if (idx < 0) return
  const tab = tabs[idx]
  if (id === activeTabId) snapshotActiveTab()
  if (tab.dirty && !window.confirm(`“${tab.name}”有未保存的修改，确定关闭吗？`)) return
  tabs.splice(idx, 1)
  if (!tabs.length) {
    const fresh: TabState = {
      id: `tab-${++tabSeq}`,
      handle: null,
      name: '未命名.md',
      text: '',
      dirty: false,
      anchor: 0,
      head: 0,
      scrollTop: 0,
    }
    tabs.push(fresh)
    applyActiveTab(fresh)
    editor.focus()
    return
  }
  if (id === activeTabId) {
    const next = tabs[Math.min(idx, tabs.length - 1)]
    applyActiveTab(next)
    editor.focus()
  } else {
    renderTabs()
  }
}

function cycleTab(dir: 1 | -1): void {
  if (tabs.length < 2) return
  const idx = tabs.findIndex((t) => t.id === activeTabId)
  switchTab(tabs[(idx + dir + tabs.length) % tabs.length].id)
}

function hasDirtyTabs(): boolean {
  return tabs.some((t) => t.dirty)
}

// ---------- file actions ----------

function loadOpened(opened: { name: string; text: string; handle: MdFileHandle | null }): void {
  // 同一文件已打开 → 切到对应标签页，避免重复打开
  const existing = tabs.find((t) => {
    if (opened.handle?.path && t.handle?.path) return t.handle.path === opened.handle.path
    if (opened.handle && !opened.handle.path && t.handle && !t.handle.path) return t.name === opened.name
    return false
  })
  if (existing) {
    if (existing.id !== activeTabId) {
      existing.text = opened.text
      existing.handle = opened.handle
      existing.name = opened.name
      existing.dirty = false
      switchTab(existing.id)
    }
    if (opened.handle) void pushRecent(opened.handle).then(renderRecentMenu)
    return
  }

  const curDoc = editor.getMarkdown()
  const currentEmpty = !dirty && !fileHandle && (curDoc.trim() === '' || curDoc === WELCOME_DOC)
  if (currentEmpty) {
    fileHandle = opened.handle
    fileName = opened.name
    dirty = false
    loadingTab = true
    editor.setMarkdown(opened.text)
    loadingTab = false
    const cur = tabs.find((t) => t.id === activeTabId)
    if (cur) {
      cur.handle = opened.handle
      cur.name = opened.name
      cur.text = opened.text
      cur.dirty = false
      cur.anchor = 0
      cur.head = 0
      cur.scrollTop = 0
    }
    refreshAll()
    renderTabs()
  } else {
    snapshotActiveTab()
    const tab: TabState = {
      id: `tab-${++tabSeq}`,
      handle: opened.handle,
      name: opened.name,
      text: opened.text,
      dirty: false,
      anchor: 0,
      head: 0,
      scrollTop: 0,
    }
    tabs.push(tab)
    applyActiveTab(tab)
  }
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
  newTab()
}

function toggleSource(): void {
  const on = editor.toggleSourceMode()
  $('btn-source').setAttribute('aria-pressed', on ? 'true' : 'false')
}

function toggleSidebar(): void {
  const hidden = sidebar.classList.toggle('hidden')
  $('btn-outline').setAttribute('aria-pressed', hidden ? 'false' : 'true')
}

// ---------- export menu / 最近文件 ----------

const exportWrap = $('export-wrap') as HTMLElement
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
  exportHtmlWithFeedback()
})

$('menu-export-pdf').addEventListener('click', () => {
  closeMenus()
  exportPdfWithFeedback()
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

// ---------- 命令面板 ----------

function insertLink(): void {
  const sel = editor.view.state.selection.main
  const text = editor.view.state.doc.sliceString(sel.from, sel.to) || '链接文字'
  const url = window.prompt('链接地址', 'https://')
  if (!url) return
  const insert = `[${text}](${url})`
  editor.view.dispatch({
    changes: { from: sel.from, to: sel.to, insert },
    selection: { anchor: sel.from + insert.length },
    scrollIntoView: true,
  })
  editor.focus()
}

const UPDATE_CHECK_KEY = 'md-editor:last-update-check'

async function installUpdate(update: UpdaterUpdate): Promise<void> {
  try {
    statSavedText.textContent = '正在下载更新…'
    await update.downloadAndInstall((event) => {
      if (event.event === 'Started' && event.data.contentLength) {
        statSavedText.textContent = `正在下载更新（${Math.round(event.data.contentLength / 1024)} KB）…`
      } else if (event.event === 'Progress') {
        statSavedText.textContent = '正在下载更新…'
      } else if (event.event === 'Finished') {
        statSavedText.textContent = '正在安装更新…'
      }
    })
    await relaunchApp()
  } catch (e) {
    console.error('[md-edit] update install failed:', e)
    statSavedText.textContent = '更新失败'
    window.alert(`更新失败：${String((e as Error)?.message ?? e)}`)
  }
}

function promptInstallUpdate(update: UpdaterUpdate): void {
  const notes = update.body ? `\n\n${update.body.slice(0, 300)}` : ''
  const dirtyNote = hasDirtyTabs()
    ? '\n\n⚠ 当前有未保存的修改，建议先取消并保存所有文档后再更新，否则重启会丢失未保存内容。'
    : ''
  const ok = window.confirm(
    `发现新版本 v${update.version}（当前 v${__APP_VERSION__}）。${notes}${dirtyNote}\n\n是否立即下载并安装？安装完成后应用会自动重启。`,
  )
  if (ok) {
    void installUpdate(update)
  } else {
    void update.close().catch(() => {})
  }
}

async function checkUpdates(): Promise<void> {
  // 桌面端优先使用 Tauri updater（校验签名、支持一键下载安装并重启）
  if (isTauri()) {
    try {
      const update = await checkUpdater()
      if (!update) {
        window.alert(`当前已是最新版本（v${__APP_VERSION__}）。`)
        return
      }
      try {
        localStorage.setItem(UPDATE_CHECK_KEY, String(Date.now()))
      } catch {
        // ignore
      }
      promptInstallUpdate(update)
      return
    } catch (e) {
      console.warn('[md-edit] updater check failed, fallback to GitHub API:', e)
    }
  }
  try {
    const info = await checkForUpdates(__APP_VERSION__)
    if (info.hasUpdate) {
      const ok = window.confirm(`发现新版本 v${info.latest}（当前 v${__APP_VERSION__}）。\n\n是否打开下载页面？`)
      if (ok) openExternalLink(info.url)
    } else {
      window.alert(`当前已是最新版本（v${__APP_VERSION__}）。`)
    }
  } catch (e) {
    console.error('[md-edit] update check failed:', e)
    window.alert(
      `检查更新失败：${String((e as Error)?.message ?? e)}\n\n请检查网络连接，或访问 https://github.com/dxc-deng/md-edit/releases/latest`,
    )
  }
}

/** 启动后后台自动检查更新（每天最多一次），有新版本时询问安装。 */
async function checkUpdateInBackground(): Promise<void> {
  if (!isTauri()) return
  if (!getSettings().autoUpdateCheck) return
  try {
    const last = Number(localStorage.getItem(UPDATE_CHECK_KEY) ?? 0)
    if (Date.now() - last < 24 * 60 * 60 * 1000) return
    await new Promise((r) => setTimeout(r, 5000))
    const update = await checkUpdater()
    try {
      localStorage.setItem(UPDATE_CHECK_KEY, String(Date.now()))
    } catch {
      // ignore
    }
    if (update) promptInstallUpdate(update)
  } catch (e) {
    // 离线或端点不可达：静默忽略
    console.debug('[md-edit] background update check skipped:', e)
  }
}

const palette = new CommandPalette(
  (): Command[] => [
    // 文件
    { id: 'file.new', title: '新建文件', category: '文件', shortcut: 'Ctrl+Alt+N', keywords: 'new xinjian', run: newFile },
    { id: 'file.open', title: '打开文件…', category: '文件', shortcut: 'Ctrl+O', keywords: 'open dakai', run: () => void openFile() },
    { id: 'file.import-pandoc', title: '导入并转换为 Markdown…（Pandoc）', category: '文件', keywords: 'import pandoc docx word daoru zhuanhuan', run: () => void importPandocWithFeedback() },
    { id: 'file.quick-open', title: '快速打开最近文件…', category: '文件', shortcut: 'Ctrl+P', keywords: 'quick open recent kuaijie dakai zuijin', run: () => void openQuickOpen() },
    { id: 'file.save', title: '保存', category: '文件', shortcut: 'Ctrl+S', keywords: 'save baocun', run: () => void save() },
    { id: 'file.save-as', title: '另存为…', category: '文件', shortcut: 'Ctrl+Shift+S', keywords: 'save as lingcunwei', run: () => void saveAs() },
    // 标签页
    { id: 'tab.new', title: '新建标签页', category: '标签页', shortcut: 'Ctrl+T', keywords: 'new tab xinjian biaoqianye', run: newTab },
    { id: 'tab.close', title: '关闭当前标签页', category: '标签页', shortcut: 'Ctrl+W', keywords: 'close tab guanbi biaoqianye', run: () => closeTab(activeTabId) },
    { id: 'tab.next', title: '下一个标签页', category: '标签页', shortcut: 'Ctrl+Tab', keywords: 'next tab xiayige biaoqianye', run: () => cycleTab(1) },
    { id: 'tab.prev', title: '上一个标签页', category: '标签页', shortcut: 'Ctrl+Shift+Tab', keywords: 'previous prev tab shangyige biaoqianye', run: () => cycleTab(-1) },
    // 导出
    { id: 'export.html', title: '导出 HTML…', category: '导出', keywords: 'export html daochu', run: exportHtmlWithFeedback },
    { id: 'export.pdf', title: '导出 PDF…', category: '导出', keywords: 'export pdf print daochu', run: exportPdfWithFeedback },
    ...PANDOC_EXPORT_FORMATS.map(
      (fmt): Command => ({
        id: `export.pandoc.${fmt.id}`,
        title: `导出 ${fmt.label}（Pandoc）`,
        category: '导出',
        keywords: `pandoc export ${fmt.id} daochu zhuanhuan`,
        run: () => void exportPandocWithFeedback(fmt.id),
      }),
    ),
    // 视图
    { id: 'view.source', title: '切换源码模式', category: '视图', shortcut: 'Ctrl+/', keywords: 'source mode yuandaima', run: toggleSource },
    { id: 'view.outline', title: '切换大纲侧栏', category: '视图', keywords: 'outline sidebar dagang', run: toggleSidebar },
    { id: 'view.theme', title: '切换明暗主题', category: '视图', keywords: 'theme dark light zhuti', run: toggleTheme },
    { id: 'view.settings', title: '打开设置…', category: '视图', shortcut: 'Ctrl+,', keywords: 'settings preferences shezhi', run: openSettings },
    { id: 'view.shortcuts', title: '快捷键速查…', category: '视图', shortcut: 'Ctrl+Shift+/', keywords: 'shortcuts keyboard kuaijiejian', run: () => openShortcutsPanel({ onClose: () => editor.focus() }) },
    // 格式
    { id: 'fmt.bold', title: '加粗', category: '格式', shortcut: 'Ctrl+B', keywords: 'bold strong jiacu', run: () => wrapInline(editor.view, '**') },
    { id: 'fmt.italic', title: '斜体', category: '格式', shortcut: 'Ctrl+I', keywords: 'italic em xieti', run: () => wrapInline(editor.view, '*') },
    { id: 'fmt.strike', title: '删除线', category: '格式', keywords: 'strike delete shanchuxian', run: () => wrapInline(editor.view, '~~') },
    { id: 'fmt.highlight', title: '强调高亮', category: '格式', keywords: 'highlight mark qiangdiao gaoliang', run: () => wrapInline(editor.view, '==') },
    { id: 'fmt.code', title: '行内代码', category: '格式', keywords: 'inline code hangneidaima', run: () => wrapInline(editor.view, '`') },
    { id: 'fmt.link', title: '插入链接', category: '格式', keywords: 'link lianjie', run: insertLink },
    // 段落
    { id: 'para.h1', title: '一级标题', category: '段落', keywords: 'heading h1 biaoti', run: () => applyHeading(editor.view, 1) },
    { id: 'para.h2', title: '二级标题', category: '段落', keywords: 'heading h2 biaoti', run: () => applyHeading(editor.view, 2) },
    { id: 'para.h3', title: '三级标题', category: '段落', keywords: 'heading h3 biaoti', run: () => applyHeading(editor.view, 3) },
    { id: 'para.bullet', title: '无序列表', category: '段落', keywords: 'bullet list wuxu liebiao', run: () => applyLinePrefix(editor.view, 'bullet') },
    { id: 'para.ordered', title: '有序列表', category: '段落', keywords: 'ordered number list youxu liebiao', run: () => applyLinePrefix(editor.view, 'ordered') },
    { id: 'para.task', title: '任务列表', category: '段落', keywords: 'task todo list renwu liebiao', run: () => applyLinePrefix(editor.view, 'task') },
    { id: 'para.quote', title: '引用', category: '段落', keywords: 'quote blockquote yinyong', run: () => applyLinePrefix(editor.view, 'quote') },
    // 插入
    { id: 'insert.table', title: '插入表格', category: '插入', keywords: 'table biaoge', run: () => insertTable(editor.view) },
    { id: 'insert.code', title: '插入代码块', category: '插入', keywords: 'code block fence daimakuai', run: () => insertCodeBlock(editor.view) },
    { id: 'insert.math', title: '插入公式块', category: '插入', keywords: 'math formula latex gongshi', run: () => insertMathBlock(editor.view) },
    { id: 'insert.hr', title: '插入分割线', category: '插入', keywords: 'hr divider rule fengexian', run: () => insertRule(editor.view) },
    // 帮助
    { id: 'help.update', title: '检查更新…', category: '帮助', keywords: 'update upgrade gengxin jiancha', run: () => void checkUpdates() },
    { id: 'help.about', title: '关于 md-edit', category: '帮助', keywords: 'about version guanyu banben', run: () => window.alert(`md-edit v${__APP_VERSION__}\nTypora 风格的所见即所得 Markdown 编辑器\nhttps://github.com/dxc-deng/md-edit`) },
  ],
  { onClose: () => editor.focus() },
)
;(window as unknown as Record<string, unknown>).__mdPalette = palette

// ---------- 快速打开最近文件（Ctrl+P） ----------

let quickOpenCommands: Command[] = []
const quickOpen = new CommandPalette(() => quickOpenCommands, {
  placeholder: '输入文件名搜索最近文件…',
  emptyText: '暂无最近文件，请先按 Ctrl+O 打开文件',
  ariaLabel: '快速打开',
  onClose: () => editor.focus(),
})
;(window as unknown as Record<string, unknown>).__mdQuickOpen = quickOpen

async function openQuickOpen(): Promise<void> {
  const recents = await getRecents()
  quickOpenCommands = recents.map((entry) => ({
    id: `recent:${entry.id}`,
    title: entry.name,
    category: '最近文件',
    keywords: entry.path ?? entry.name,
    run: () => void openRecent(entry),
  }))
  quickOpen.open()
}
;(window as unknown as Record<string, unknown>).__mdTabs = {
  list: () => tabs,
  activeId: () => activeTabId,
  switchTab,
  closeTab,
  newTab,
  cycleTab,
}

function openSettings(): void {
  openSettingsPanel({
    onClose: () => editor.focus(),
    onCheckUpdates: () => void checkUpdates(),
    onShortcuts: () => openShortcuts(),
  })
}

function openShortcuts(): void {
  openShortcutsPanel({ onClose: () => editor.focus() })
}

function quitApp(): void {
  if (hasDirtyTabs() && !window.confirm('有未保存的修改，确定要退出吗？')) return
  void closeWindow().catch((e) => console.error('[md-edit] close window failed:', e))
}

// ---------- 应用内菜单栏（跟随应用主题的 HTML 菜单，非系统原生） ----------

const MENU_DEFS: MenuDef[] = [
  {
    id: 'file',
    label: '文件',
    items: [
      { id: 'file.new-tab', label: '新建标签页', shortcut: 'Ctrl+T', action: () => newTab() },
      { id: 'file.open', label: '打开…', shortcut: 'Ctrl+O', action: () => void openFile() },
      { id: 'file.import', label: '导入并转换为 Markdown…', action: () => void importPandocWithFeedback() },
      { type: 'separator' },
      { id: 'file.save', label: '保存', shortcut: 'Ctrl+S', action: () => void save() },
      { id: 'file.save-as', label: '另存为…', shortcut: 'Ctrl+Shift+S', action: () => void saveAs() },
      { type: 'separator' },
      { id: 'file.close-tab', label: '关闭当前标签页', shortcut: 'Ctrl+W', action: () => closeTab(activeTabId) },
      { id: 'app.quit', label: '退出', action: () => quitApp() },
    ],
  },
  {
    id: 'edit',
    label: '编辑',
    items: [
      { id: 'edit.undo', label: '撤销', shortcut: 'Ctrl+Z', action: () => { undo(editor.view); editor.focus() } },
      { id: 'edit.redo', label: '重做', shortcut: 'Ctrl+Shift+Z', action: () => { redo(editor.view); editor.focus() } },
      { type: 'separator' },
      { id: 'edit.find', label: '查找与替换', shortcut: 'Ctrl+F', action: () => openSearchPanel(editor.view) },
      { id: 'edit.palette', label: '命令面板…', shortcut: 'Ctrl+K', action: () => palette.toggle() },
    ],
  },
  {
    id: 'view',
    label: '视图',
    items: [
      { id: 'view.source', label: '切换源码模式', shortcut: 'Ctrl+/', action: () => toggleSource() },
      { id: 'view.outline', label: '切换大纲侧栏', action: () => toggleSidebar() },
      { id: 'view.theme', label: '切换明暗主题', action: () => toggleTheme() },
      { type: 'separator' },
      { id: 'view.settings', label: '设置…', shortcut: 'Ctrl+,', action: () => openSettings() },
      { id: 'view.shortcuts', label: '快捷键速查…', shortcut: 'Ctrl+Shift+/', action: () => openShortcuts() },
    ],
  },
  {
    id: 'export',
    label: '导出',
    items: [
      { id: 'export.html', label: '导出 HTML…', action: () => exportHtmlWithFeedback() },
      { id: 'export.pdf', label: '导出 PDF…', action: () => exportPdfWithFeedback() },
      { type: 'separator' },
      {
        type: 'submenu',
        label: '使用 Pandoc 导出',
        items: PANDOC_EXPORT_FORMATS.map((fmt) => ({
          id: `export.pandoc.${fmt.id}`,
          label: fmt.label,
          action: () => void exportPandocWithFeedback(fmt.id),
        })),
      },
    ],
  },
  {
    id: 'help',
    label: '帮助',
    items: [
      { id: 'help.update', label: '检查更新…', action: () => void checkUpdates() },
      {
        id: 'help.about',
        label: '关于 md-edit',
        action: () =>
          window.alert(
            `md-edit v${__APP_VERSION__}\nTypora 风格的所见即所得 Markdown 编辑器\nhttps://github.com/dxc-deng/md-edit`,
          ),
      },
    ],
  },
]

const menuBar = new MenuBar($('app-menubar'), MENU_DEFS)
;(window as unknown as Record<string, unknown>).__mdMenuBar = menuBar

// ---------- wiring ----------

$('btn-new').addEventListener('click', newFile)
$('btn-open').addEventListener('click', () => void openFile())
$('btn-save').addEventListener('click', () => void save())
$('btn-source').addEventListener('click', toggleSource)
$('btn-outline').addEventListener('click', toggleSidebar)
$('btn-theme').addEventListener('click', toggleTheme)
$('btn-command').addEventListener('click', () => palette.toggle())
$('btn-settings').addEventListener('click', openSettings)

tabbarEl.addEventListener('click', (e) => {
  const target = e.target as HTMLElement
  if (target.closest('.tab-add')) {
    newTab()
    return
  }
  const closeBtn = target.closest('.tab-close') as HTMLElement | null
  if (closeBtn?.dataset.closeTab) {
    closeTab(closeBtn.dataset.closeTab)
    return
  }
  const tabEl = target.closest('.tab') as HTMLElement | null
  if (tabEl?.dataset.tabId) switchTab(tabEl.dataset.tabId)
})

tabbarEl.addEventListener('auxclick', (e) => {
  if (e.button !== 1) return
  const tabEl = (e.target as HTMLElement).closest('.tab') as HTMLElement | null
  if (tabEl?.dataset.tabId) {
    e.preventDefault()
    closeTab(tabEl.dataset.tabId)
  }
})

tabbarEl.addEventListener('keydown', (e) => {
  const tabEl = (e.target as HTMLElement).closest('.tab') as HTMLElement | null
  if (!tabEl?.dataset.tabId) return
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault()
    switchTab(tabEl.dataset.tabId)
  } else if (e.key === 'Delete') {
    e.preventDefault()
    closeTab(tabEl.dataset.tabId)
  }
})

window.addEventListener('keydown', (e) => {
  const mod = e.ctrlKey || e.metaKey
  if (!mod) return
  const key = e.key.toLowerCase()
  if (key === 'k' && !e.shiftKey && !e.altKey) {
    e.preventDefault()
    palette.toggle()
    return
  }
  if (key === ',' && !e.shiftKey && !e.altKey) {
    e.preventDefault()
    openSettings()
    return
  }
  if ((e.key === '?' || (e.key === '/' && e.shiftKey)) && !e.altKey) {
    e.preventDefault()
    openShortcuts()
    return
  }
  if (key === 'p' && !e.shiftKey && !e.altKey) {
    e.preventDefault()
    if (quickOpen.isOpen) quickOpen.close()
    else void openQuickOpen()
    return
  }
  if (key === 't' && !e.shiftKey && !e.altKey) {
    e.preventDefault()
    newTab()
    return
  }
  if (key === 'w' && !e.shiftKey && !e.altKey) {
    e.preventDefault()
    closeTab(activeTabId)
    return
  }
  if (e.key === 'Tab') {
    e.preventDefault()
    cycleTab(e.shiftKey ? -1 : 1)
    return
  }
  if (key === 's' && e.shiftKey) {
    e.preventDefault()
    void saveAs()
  } else if (key === 's') {
    e.preventDefault()
    void save()
  } else if (key === 'o') {
    e.preventDefault()
    void openFile()
  } else if (e.key === '/' && !e.shiftKey) {
    e.preventDefault()
    toggleSource()
  } else if (key === 'n' && e.altKey) {
    e.preventDefault()
    newFile()
  } else if (key === 'e') {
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
  if (hasDirtyTabs()) {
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
      if (!hasDirtyTabs()) return true
      return window.confirm('有未保存的修改，确定要关闭吗？')
    })
    const initial = await initialFile()
    if (initial) await openPathFromDesktop(initial)
  } catch (e) {
    console.error('[md-edit] desktop init failed:', e)
  }
  void checkUpdateInBackground()
}

initTabs()
refreshAll()
editor.focus()
if (isTauri()) void initDesktop()
