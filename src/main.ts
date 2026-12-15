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
  if (!getSettings().autosave) return
  clearTimeout(autosaveTimer)
  autosaveTimer = window.setTimeout(async () => {
    if (!fileHandle || !getSettings().autosave) return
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

const palette = new CommandPalette(
  (): Command[] => [
    // 文件
    { id: 'file.new', title: '新建文件', category: '文件', shortcut: 'Ctrl+Alt+N', keywords: 'new xinjian', run: newFile },
    { id: 'file.open', title: '打开文件…', category: '文件', shortcut: 'Ctrl+O', keywords: 'open dakai', run: () => void openFile() },
    { id: 'file.save', title: '保存', category: '文件', shortcut: 'Ctrl+S', keywords: 'save baocun', run: () => void save() },
    { id: 'file.save-as', title: '另存为…', category: '文件', shortcut: 'Ctrl+Shift+S', keywords: 'save as lingcunwei', run: () => void saveAs() },
    // 导出
    { id: 'export.html', title: '导出 HTML…', category: '导出', keywords: 'export html daochu', run: () => void exportHtmlFile(fileName, editor.getMarkdown()) },
    { id: 'export.pdf', title: '导出 / 打印 PDF…', category: '导出', keywords: 'export pdf print daochu', run: () => void printPdf(fileName, editor.getMarkdown()) },
    // 视图
    { id: 'view.source', title: '切换源码模式', category: '视图', shortcut: 'Ctrl+/', keywords: 'source mode yuandaima', run: toggleSource },
    { id: 'view.outline', title: '切换大纲侧栏', category: '视图', keywords: 'outline sidebar dagang', run: toggleSidebar },
    { id: 'view.theme', title: '切换明暗主题', category: '视图', keywords: 'theme dark light zhuti', run: toggleTheme },
    { id: 'view.settings', title: '打开设置…', category: '视图', shortcut: 'Ctrl+,', keywords: 'settings preferences shezhi', run: () => openSettingsPanel({ onClose: () => editor.focus() }) },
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
  ],
  { onClose: () => editor.focus() },
)
;(window as unknown as Record<string, unknown>).__mdPalette = palette

function openSettings(): void {
  openSettingsPanel({ onClose: () => editor.focus() })
}

function openShortcuts(): void {
  openShortcutsPanel({ onClose: () => editor.focus() })
}

// ---------- wiring ----------

$('btn-new').addEventListener('click', newFile)
$('btn-open').addEventListener('click', () => void openFile())
$('btn-save').addEventListener('click', () => void save())
$('btn-source').addEventListener('click', toggleSource)
$('btn-outline').addEventListener('click', toggleSidebar)
$('btn-theme').addEventListener('click', toggleTheme)
$('btn-command').addEventListener('click', () => palette.toggle())
$('btn-settings').addEventListener('click', openSettings)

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
