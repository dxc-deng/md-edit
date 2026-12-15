import { Prec } from '@codemirror/state'
import type { EditorState, Extension } from '@codemirror/state'
import { ViewPlugin, keymap } from '@codemirror/view'
import type { EditorView, ViewUpdate } from '@codemirror/view'
import { syntaxTree } from '@codemirror/language'

/* ============ 命令定义 ============ */

interface SlashItem {
  name: string
  keywords: string[]
  /** 菜单里显示的快捷说明（可选） */
  detail?: string
  icon: string
  apply: (view: EditorView, range: { from: number; to: number }) => void
  /** 选中后先打开尺寸选择器（表格用），再插入对应模板 */
  picker?: boolean
}

const ICONS = {
  h1: '<path d="M5 5v14" /><path d="M12 5v14" /><path d="M5 12h7" /><path d="M16 10l3-2v11" />',
  h2: '<path d="M4 5v14" /><path d="M11 5v14" /><path d="M4 12h7" /><path d="M15 9a3 3 0 1 1 4 3c-1.2 1-4 2.5-4 7h5" />',
  h3: '<path d="M4 5v14" /><path d="M11 5v14" /><path d="M4 12h7" /><path d="M15 8.5a2.5 2.5 0 1 1 3.5 3.5c-2 .8-3.5 1.4-3.5 3.5a3 3 0 1 0 5.5 2" />',
  list: '<path d="M8 6h13" /><path d="M8 12h13" /><path d="M8 18h13" /><path d="M3.5 6h.01" /><path d="M3.5 12h.01" /><path d="M3.5 18h.01" />',
  olist: '<path d="M10 6h11" /><path d="M10 12h11" /><path d="M10 18h11" /><path d="M4 6h1.5v4" /><path d="M4 10h3" /><path d="M4 17a2 2 0 1 1 2 2c-1 0-2 .5-2 1.5h3" />',
  task: '<rect x="3" y="4.5" width="7" height="7" rx="1.5" /><path d="M5.5 8l1.6 1.6L10 6.8" /><path d="M14 8h7" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><path d="M14 17.5h7" />',
  quote: '<path d="M6 4h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z" /><path d="M8 8h8" /><path d="M8 12h8" /><path d="M8 16h4" />',
  code: '<rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 11l-2 2.5L9 16" /><path d="M15 11l2 2.5L15 16" />',
  table: '<rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 10h18" /><path d="M3 15h18" /><path d="M9.7 4v16" /><path d="M14.3 4v16" />',
  hr: '<path d="M3 12h18" /><path d="M6 7h12" opacity="0.4" /><path d="M6 17h12" opacity="0.4" />',
  math: '<path d="M4 20l6-8L4 4" opacity="0" /><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 9h6" /><path d="M9 15h6" /><path d="M15 9l-6 6" />',
}

function replaceSpan(view: EditorView, range: { from: number; to: number }, insert: string, cursorAt?: number): void {
  view.dispatch({
    changes: { from: range.from, to: range.to, insert },
    selection: { anchor: cursorAt ?? range.from + insert.length },
    scrollIntoView: true,
  })
}

/** 行首块前缀（标题 / 列表 / 引用 / 任务）：把 /query 换成前缀。 */
function blockPrefix(prefix: string) {
  return (view: EditorView, range: { from: number; to: number }) =>
    replaceSpan(view, range, prefix)
}

/** 多行块（代码块 / 表格 / 公式 / 分割线）：若 /query 独占一行则替换整行。 */
function blockTemplate(template: string, cursorOffset: number) {
  return (view: EditorView, range: { from: number; to: number }) => {
    const line = view.state.doc.lineAt(range.from)
    const wholeLine = line.text === view.state.doc.sliceString(range.from, range.to)
    const insert = wholeLine ? template : '\n' + template + '\n'
    const base = wholeLine ? line.from : range.from
    view.dispatch({
      changes: { from: base, to: wholeLine ? line.to : range.to, insert },
      selection: { anchor: base + cursorOffset },
      scrollIntoView: true,
    })
  }
}

const ITEMS: SlashItem[] = [
  { name: '一级标题', keywords: ['标题', 'biaoti', 'h1', 'heading', 'bt'], detail: '#', icon: ICONS.h1, apply: blockPrefix('# ') },
  { name: '二级标题', keywords: ['标题', 'biaoti', 'h2', 'heading', 'bt'], detail: '##', icon: ICONS.h2, apply: blockPrefix('## ') },
  { name: '三级标题', keywords: ['标题', 'biaoti', 'h3', 'heading', 'bt'], detail: '###', icon: ICONS.h3, apply: blockPrefix('### ') },
  { name: '无序列表', keywords: ['列表', 'li', 'bullet', 'wuxu'], detail: '-', icon: ICONS.list, apply: blockPrefix('- ') },
  { name: '有序列表', keywords: ['列表', 'ol', 'number', 'youxu'], detail: '1.', icon: ICONS.olist, apply: blockPrefix('1. ') },
  { name: '任务列表', keywords: ['任务', '待办', 'todo', 'task', 'check'], detail: '- [ ]', icon: ICONS.task, apply: blockPrefix('- [ ] ') },
  { name: '引用', keywords: ['引用', 'quote', 'blockquote', 'yy'], detail: '>', icon: ICONS.quote, apply: blockPrefix('> ') },
  { name: '代码块', keywords: ['代码', 'code', 'fence', 'dm'], detail: '```', icon: ICONS.code, apply: blockTemplate('```\n\n```', 4) },
  { name: '表格', keywords: ['表格', 'table', 'bg'], detail: '选择行列', icon: ICONS.table, picker: true, apply: blockTemplate('| 列 1 | 列 2 | 列 3 |\n| --- | --- | --- |\n|  |  |  |', 2) },
  { name: '分割线', keywords: ['分割', '分界', 'hr', 'line'], detail: '---', icon: ICONS.hr, apply: blockTemplate('---', 3) },
  { name: '公式块', keywords: ['公式', '数学', 'math', 'katex', 'gs'], detail: '$$', icon: ICONS.math, apply: blockTemplate('$$\n\n$$', 3) },
]

/* ============ 浮层样式（一次性注入） ============ */

const MENU_STYLE = `
.md-slash-menu {
  position: fixed;
  z-index: 70;
  width: 300px;
  max-height: 320px;
  overflow-y: auto;
  background: var(--paper, #fff);
  color: var(--fg, #22211e);
  border: 1px solid var(--hairline, #e4e1d8);
  border-radius: 8px;
  box-shadow: 0 8px 28px rgba(20, 18, 12, 0.18);
  padding: 4px;
  font-family: var(--md-font-text, sans-serif);
}
.md-slash-item {
  appearance: none; border: none; background: transparent; width: 100%;
  display: flex; align-items: center; gap: 10px;
  padding: 7px 10px; border-radius: 6px;
  font-size: 13.5px; line-height: 1.5; text-align: left;
  color: var(--fg, #22211e); cursor: pointer;
}
.md-slash-item svg { width: 17px; height: 17px; color: var(--muted, #6d6a62); flex: none; }
.md-slash-item:hover, .md-slash-item.active { background: var(--paper-deep, #f3f1ec); }
.md-slash-item .name { font-weight: 550; }
.md-slash-item .detail {
  margin-left: auto; font-family: var(--md-font-mono, monospace);
  font-size: 11.5px; color: var(--muted, #6d6a62);
}
.md-table-picker { padding: 8px 10px 7px; user-select: none; }
.md-table-picker-title {
  display: flex; align-items: center; justify-content: space-between;
  font-size: 12px; color: var(--muted, #6d6a62); margin-bottom: 7px;
}
.md-table-picker-size { color: var(--fg, #22211e); font-weight: 600; font-variant-numeric: tabular-nums; }
.md-table-picker-grid { display: grid; grid-template-columns: repeat(8, 20px); gap: 3px; }
.md-table-cell {
  appearance: none; width: 20px; height: 20px; padding: 0;
  border: 1px solid var(--hairline, #e4e1d8); border-radius: 3px;
  background: transparent; cursor: pointer;
}
.md-table-cell.on {
  background: var(--accent, #b03d2e); border-color: var(--accent, #b03d2e);
  opacity: 0.88;
}
.md-table-cell:hover { border-color: var(--accent, #b03d2e); }
.md-table-picker-hint { margin-top: 7px; font-size: 11px; color: var(--muted, #6d6a62); }
`

let stylesInjected = false
function ensureStyles(): void {
  if (stylesInjected) return
  stylesInjected = true
  const style = document.createElement('style')
  style.id = 'md-slash-menu-style'
  style.textContent = MENU_STYLE
  document.head.append(style)
}

/* ============ 守卫与检测（纯函数，供测试与插件共用） ============ */

function inCodeContext(state: EditorState, pos: number): boolean {
  const tree = syntaxTree(state)
  // 大文档粘贴后光标可能位于已解析范围之外，此时无从判断，放行。
  if (pos > tree.length) return false
  let node = tree.resolveInner(pos, -1)
  for (let n: typeof node | null = node; n; n = n.parent) {
    if (n.name === 'FencedCode' || n.name === 'CodeBlock' || n.name === 'CodeText' || n.name === 'InlineCode') {
      return true
    }
  }
  return false
}

export interface SlashTrigger {
  /** 「/」本身的位置（应用命令时连斜杠一起替换） */
  from: number
  to: number
  query: string
}

const SLASH_TAIL = /[/／]([^/\s／]*)$/

/**
 * 光标处是否为「/命令」触发态：
 * 斜杠需位于行首、空白、CJK 字符或全角标点之后；紧跟拉丁字母/数字
 * （URL、路径）不触发；代码上下文不触发。
 */
export function detectSlashQuery(state: EditorState): SlashTrigger | null {
  const sel = state.selection.main
  if (!sel.empty) return null
  const head = sel.head
  const line = state.doc.lineAt(head)
  const before = state.doc.sliceString(line.from, head)
  const m = SLASH_TAIL.exec(before)
  if (!m || m[1].length > 24 || inCodeContext(state, head)) return null

  const slashIdx = before.length - m[1].length - 1
  const prev = slashIdx > 0 ? before[slashIdx - 1] : ''
  const prevOk =
    prev === '' ||
    /\s/.test(prev) ||
    /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/.test(prev) ||
    /[，。、；：！？…—·（）【】《》「」『』“”‘’～％]/.test(prev)
  if (!prevOk) return null

  return { from: head - m[1].length - 1, to: head, query: m[1].toLowerCase() }
}

/** 按查询词过滤命令项（空查询返回全部）。 */
export function filterSlashItems(query: string): SlashItem[] {
  return ITEMS.filter(
    (it) =>
      query === '' ||
      it.name.toLowerCase().includes(query) ||
      it.keywords.some((k) => k.includes(query) || query.includes(k)),
  )
}

/** 生成 rows 行（含表头）× cols 列的 GFM 表格模板。 */
export function buildTableTemplate(rows: number, cols: number): string {
  const r = Math.max(1, Math.floor(rows))
  const c = Math.max(1, Math.floor(cols))
  const header = `| ${Array.from({ length: c }, (_, i) => `列 ${i + 1}`).join(' | ')} |`
  const delimiter = `| ${Array.from({ length: c }, () => '---').join(' | ')} |`
  const body: string[] = []
  for (let i = 0; i < r - 1; i++) {
    body.push(`| ${Array.from({ length: c }, () => '').join(' | ')} |`)
  }
  return [header, delimiter, ...body].join('\n')
}

/* ============ 插件 ============ */

const PICKER_ROWS = 6
const PICKER_COLS = 8

class SlashMenuPlugin {
  readonly view: EditorView
  readonly container: HTMLDivElement
  readonly listEl: HTMLDivElement
  readonly pickerEl: HTMLDivElement
  readonly gridEl: HTMLDivElement
  readonly sizeEl: HTMLSpanElement
  open = false
  active = 0
  filtered: SlashItem[] = []
  range: { from: number; to: number } = { from: 0, to: 0 }
  pickerOpen = false
  pickRows = 3
  pickCols = 3
  private hideTimer: number | undefined

  constructor(view: EditorView) {
    this.view = view
    ensureStyles()
    this.container = document.createElement('div')
    this.container.className = 'md-slash-menu'
    this.container.style.display = 'none'
    this.listEl = document.createElement('div')

    const picker = document.createElement('div')
    picker.className = 'md-table-picker'
    picker.style.display = 'none'
    const title = document.createElement('div')
    title.className = 'md-table-picker-title'
    const titleText = document.createElement('span')
    titleText.textContent = '插入表格'
    this.sizeEl = document.createElement('span')
    this.sizeEl.className = 'md-table-picker-size'
    title.append(titleText, this.sizeEl)
    this.gridEl = document.createElement('div')
    this.gridEl.className = 'md-table-picker-grid'
    for (let r = 0; r < PICKER_ROWS; r++) {
      for (let c = 0; c < PICKER_COLS; c++) {
        const cell = document.createElement('button')
        cell.type = 'button'
        cell.className = 'md-table-cell'
        cell.dataset.row = String(r + 1)
        cell.dataset.col = String(c + 1)
        cell.setAttribute('aria-label', `${r + 1} 行 ${c + 1} 列`)
        cell.addEventListener('mouseenter', () => this.setPick(r + 1, c + 1))
        cell.addEventListener('focus', () => this.setPick(r + 1, c + 1))
        cell.addEventListener('click', (e) => {
          e.preventDefault()
          this.applyTable(r + 1, c + 1)
        })
        this.gridEl.append(cell)
      }
    }
    const hint = document.createElement('div')
    hint.className = 'md-table-picker-hint'
    hint.textContent = '点击选择行列 · 方向键调整 · Enter 插入 · Esc 取消'
    picker.append(title, this.gridEl, hint)
    this.pickerEl = picker

    this.container.append(this.listEl, this.pickerEl)
    // mousedown 阻止默认，保持编辑器焦点与选区
    this.container.addEventListener('mousedown', (e) => e.preventDefault())
    this.listEl.addEventListener('click', (e) => {
      const target = (e.target as HTMLElement).closest('.md-slash-item') as HTMLElement | null
      if (!target) return
      this.active = Number(target.dataset.index)
      this.apply()
    })
    document.body.append(this.container)
    view.dom.addEventListener('blur', this.onBlur)
  }

  private openPicker(): void {
    this.pickerOpen = true
    this.listEl.style.display = 'none'
    this.pickerEl.style.display = 'block'
    this.pickRows = 3
    this.pickCols = 3
    this.setPick(3, 3)
    setTimeout(() => {
      if (this.open) {
        try {
          this.place()
        } catch (e) {
          console.warn('[md-edit] slash menu place failed:', e)
        }
      }
    }, 0)
  }

  private closePicker(): void {
    this.pickerOpen = false
    this.pickerEl.style.display = 'none'
    this.listEl.style.display = ''
  }

  private setPick(rows: number, cols: number): void {
    this.pickRows = Math.min(PICKER_ROWS, Math.max(1, rows))
    this.pickCols = Math.min(PICKER_COLS, Math.max(1, cols))
    this.sizeEl.textContent = `${this.pickRows} 行 × ${this.pickCols} 列`
    const cells = this.gridEl.children
    for (let i = 0; i < cells.length; i++) {
      const cell = cells[i] as HTMLElement
      const on = Number(cell.dataset.row) <= this.pickRows && Number(cell.dataset.col) <= this.pickCols
      cell.classList.toggle('on', on)
    }
  }

  private applyTable(rows: number, cols: number): void {
    const template = buildTableTemplate(rows, cols)
    const range = { ...this.range }
    this.hide()
    blockTemplate(template, 2)(this.view, range)
  }

  /** 选择器打开时方向键调整行列；菜单态时上下移动高亮项。 */
  moveVertical(delta: number): void {
    if (this.pickerOpen) {
      this.setPick(this.pickRows + delta, this.pickCols)
      return
    }
    this.move(delta)
  }

  moveHorizontal(delta: number): void {
    if (!this.pickerOpen) return
    this.setPick(this.pickRows, this.pickCols + delta)
  }

  enter(): void {
    if (this.pickerOpen) {
      this.applyTable(this.pickRows, this.pickCols)
      return
    }
    this.apply()
  }

  private onBlur = () => {
    // 延迟一帧，避免点击菜单项（先 blur 后 click）时误关
    this.hideTimer = window.setTimeout(() => this.hide(), 180)
  }

  update(update: ViewUpdate) {
    // 注意：这里刻意【不】跳过 IME 组合期——中文输入法下每次按键都包在
    // composition 里，若跳过则菜单永远无法唤出。本插件只读状态 + 定位浮层，
    // 组合期重算是安全的（替换类装饰层的组合期冻结在装饰插件里，与此无关）。
    if (this.open) clearTimeout(this.hideTimer)
    // 浮层绝不能把异常抛回编辑器更新循环（否则 CodeMirror 会销毁本插件）。
    try {
      if (this.pickerOpen && update.docChanged) this.closePicker()
      this.recompute()
    } catch (e) {
      console.warn('[md-edit] slash menu update failed:', e)
      this.hide()
    }
  }

  recompute(): void {
    const trigger = detectSlashQuery(this.view.state)
    if (!trigger) return this.hide()

    this.filtered = filterSlashItems(trigger.query)
    if (!this.filtered.length) return this.hide()

    this.range = { from: trigger.from, to: trigger.to }
    this.active = 0
    this.render()
    this.open = true
    this.container.style.display = 'block'
    // 定位需要读取布局；在 update 周期内 coordsAtPos 不可靠。
    // setTimeout 确保在本次更新（含 DOM 刷新）完成之后测量。
    setTimeout(() => {
      if (this.open) {
        try {
          this.place()
        } catch (e) {
          console.warn('[md-edit] slash menu place failed:', e)
        }
      }
    }, 0)
  }

  private render(): void {
    this.listEl.innerHTML = ''
    this.filtered.forEach((it, i) => {
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = 'md-slash-item' + (i === this.active ? ' active' : '')
      btn.dataset.index = String(i)
      btn.innerHTML =
        `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${it.icon}</svg>` +
        `<span class="name">${it.name}</span>` +
        (it.detail ? `<span class="detail">${it.detail}</span>` : '')
      this.listEl.append(btn)
    })
    this.activeEl()?.scrollIntoView({ block: 'nearest' })
  }

  private activeEl(): HTMLElement | null {
    return this.listEl.children[this.active] as HTMLElement | undefined ?? null
  }

  private place(): void {
    const coords = this.view.coordsAtPos(this.range.from)
    if (!coords) return this.hide()
    const width = this.container.offsetWidth || 300
    const height = this.container.offsetHeight || 200
    let left = coords.left
    if (left + width > window.innerWidth - 8) left = window.innerWidth - 8 - width
    let top = coords.bottom + 6
    if (top + height > window.innerHeight - 8) top = Math.max(8, coords.top - height - 6)
    this.container.style.left = `${Math.round(left)}px`
    this.container.style.top = `${Math.round(top)}px`
  }

  move(delta: number): void {
    if (!this.filtered.length) return
    this.active = (this.active + delta + this.filtered.length) % this.filtered.length
    this.render()
  }

  apply(): void {
    const item = this.filtered[this.active]
    if (!item) return
    if (item.picker) {
      this.openPicker()
      return
    }
    const range = { ...this.range }
    this.hide()
    item.apply(this.view, range)
  }

  hide(): void {
    clearTimeout(this.hideTimer)
    if (this.pickerOpen) this.closePicker()
    if (!this.open) return
    this.open = false
    this.container.style.display = 'none'
  }

  destroy(): void {
    clearTimeout(this.hideTimer)
    this.view.dom.removeEventListener('blur', this.onBlur)
    this.container.remove()
  }
}

const slashMenuPlugin = ViewPlugin.fromClass(SlashMenuPlugin)

const slashKeymap = Prec.high(
  keymap.of([
    { key: 'ArrowUp', run: (v) => { const p = v.plugin(slashMenuPlugin); if (p?.open) { p.moveVertical(-1); return true } return false } },
    { key: 'ArrowDown', run: (v) => { const p = v.plugin(slashMenuPlugin); if (p?.open) { p.moveVertical(1); return true } return false } },
    { key: 'ArrowLeft', run: (v) => { const p = v.plugin(slashMenuPlugin); if (p?.open && p.pickerOpen) { p.moveHorizontal(-1); return true } return false } },
    { key: 'ArrowRight', run: (v) => { const p = v.plugin(slashMenuPlugin); if (p?.open && p.pickerOpen) { p.moveHorizontal(1); return true } return false } },
    { key: 'Enter', run: (v) => { const p = v.plugin(slashMenuPlugin); if (p?.open) { p.enter(); return true } return false } },
    { key: 'Escape', run: (v) => { const p = v.plugin(slashMenuPlugin); if (p?.open) { p.hide(); return true } return false } },
  ]),
)

/**
 * 「/」命令菜单：在行首或空白后输入 `/` 呼出，继续输入可按名称或拼音缩写
 * 过滤，方向键选择、回车插入对应块级结构。代码上下文中不触发。
 */
export const slashMenu = (): Extension => [slashMenuPlugin, slashKeymap]
