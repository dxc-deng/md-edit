import { EditorView, WidgetType } from '@codemirror/view'
import MarkdownIt from 'markdown-it'
import { renderToString } from 'katex'
import { resolveImageSrc } from './widgets'

export type TableAlign = 'left' | 'center' | 'right' | null

export interface TableData {
  headers: string[]
  /** One per column; null means unspecified (renderer default). */
  aligns: TableAlign[]
  rows: string[][]
}

const md = new MarkdownIt({ html: false, linkify: true, breaks: false })
// 默认校验会拒绝 data: 图片；这里允许常见的图片 data URI 与相对路径，
// 仍屏蔽 javascript: 等危险协议。
md.validateLink = (url: string): boolean => {
  const u = url.trim()
  if (/^(?:https?:|mailto:|tel:|blob:)/i.test(u)) return true
  if (/^data:image\/[a-z0-9.+-]+[;,]/.test(u)) return true
  return !/^[a-z][a-z0-9+.-]*:/i.test(u)
}

const DELIM_CELL = /^:?-+:?$/

/**
 * Split one GFM table row on unescaped `|` that are not inside a code span.
 * Handles optional leading/trailing border pipes and `\|` escapes.
 */
function splitRow(line: string): string[] {
  const s = line.trim()
  const cells: string[] = []
  let cur = ''
  let i = s.startsWith('|') ? 1 : 0
  let codeTicks = 0
  let endedOnDelimiter = false

  for (; i < s.length; i++) {
    const ch = s[i]
    if (ch === '\\' && s[i + 1] === '|') {
      cur += '|'
      i++
      endedOnDelimiter = false
      continue
    }
    if (ch === '`') {
      let run = 1
      while (s[i + run] === '`') run++
      if (codeTicks === 0) codeTicks = run
      else if (codeTicks === run) codeTicks = 0
      cur += s.slice(i, i + run)
      i += run - 1
      endedOnDelimiter = false
      continue
    }
    if (ch === '|' && codeTicks === 0) {
      cells.push(cur.trim())
      cur = ''
      endedOnDelimiter = true
      continue
    }
    cur += ch
    if (ch.trim() !== '') endedOnDelimiter = false
  }

  if (!endedOnDelimiter || cells.length === 0) cells.push(cur.trim())
  return cells
}

/**
 * Parse the markdown source of a GFM table into headers / alignments / rows.
 * Returns null when the source isn't a valid table (no delimiter row, or the
 * delimiter row's cell count doesn't match the header).
 */
export function parseTableSource(src: string): TableData | null {
  const lines = src.replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n')
  if (lines.length < 2) return null

  const headers = splitRow(lines[0])
  const delim = splitRow(lines[1])
  if (headers.length === 0 || delim.length !== headers.length) return null

  const aligns: TableAlign[] = []
  for (const cell of delim) {
    if (!DELIM_CELL.test(cell)) return null
    const left = cell.startsWith(':')
    const right = cell.endsWith(':')
    aligns.push(left && right ? 'center' : right ? 'right' : left ? 'left' : null)
  }

  const rows: string[][] = []
  for (let n = 2; n < lines.length; n++) {
    const line = lines[n]
    if (!line.trim()) continue
    const cells = splitRow(line)
    // GFM pads missing cells and drops extras to match the header column count.
    rows.push(headers.map((_, i) => cells[i] ?? ''))
  }

  return { headers, aligns, rows }
}

function escapeCell(text: string): string {
  let out = ''
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (ch === '\\' && i + 1 < text.length) {
      out += ch + text[i + 1]
      i++
      continue
    }
    if (ch === '|') {
      out += '\\|'
      continue
    }
    out += ch === '\n' || ch === '\r' ? ' ' : ch
  }
  return out.trim()
}

function alignDelim(a: TableAlign): string {
  switch (a) {
    case 'left':
      return ':---'
    case 'center':
      return ':---:'
    case 'right':
      return '---:'
    default:
      return '---'
  }
}

/** Serialize a table grid back to GFM markdown source. */
export function serializeTable(data: TableData): string {
  const cols = Math.max(1, data.headers.length)
  const rowLine = (cells: string[]): string => {
    const out: string[] = []
    for (let i = 0; i < cols; i++) out.push(escapeCell(cells[i] ?? ''))
    return `| ${out.join(' | ')} |`
  }
  const lines = [
    rowLine(data.headers),
    `| ${Array.from({ length: cols }, (_, i) => alignDelim(data.aligns[i] ?? null)).join(' | ')} |`,
  ]
  for (const row of data.rows) lines.push(rowLine(row))
  return lines.join('\n')
}

const INLINE_MATH = /(?<!\\)(\$\$([^$\n]+?)\$\$|\$(?!\$)([^$\n]+?)\$)/g

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/** 把单元格 DOM 文本节点里的 $…$ / $$…$$ 替换为 KaTeX 渲染结果（跳过代码）。 */
function renderCellMath(root: HTMLElement): void {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(n) {
      if (n.parentElement?.closest('code, pre, .katex')) return NodeFilter.FILTER_REJECT
      return (n.textContent ?? '').includes('$') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT
    },
  })
  const targets: Text[] = []
  for (let n = walker.nextNode(); n; n = walker.nextNode()) targets.push(n as Text)
  for (const node of targets) {
    const text = node.textContent ?? ''
    INLINE_MATH.lastIndex = 0
    let out = ''
    let last = 0
    let m: RegExpExecArray | null
    let changed = false
    while ((m = INLINE_MATH.exec(text))) {
      const tex = (m[2] ?? m[3] ?? '').trim()
      if (!tex) continue
      out += escapeHtml(text.slice(last, m.index))
      try {
        out += renderToString(tex, { throwOnError: false, displayMode: false, output: 'html' })
      } catch {
        out += escapeHtml(m[0])
      }
      last = m.index + m[0].length
      changed = true
    }
    if (!changed) continue
    out += escapeHtml(text.slice(last))
    const span = document.createElement('span')
    span.innerHTML = out
    node.replaceWith(...span.childNodes)
  }
}

function cellHtml(text: string): string {
  let html: string
  try {
    html = md.renderInline(text)
  } catch {
    return escapeHtml(text)
  }
  if (typeof document === 'undefined') return html
  const root = document.createElement('div')
  root.innerHTML = html
  // 图片源交给宿主解析（桌面端相对文档目录 → asset 协议 URL）
  root.querySelectorAll('img').forEach((img) => {
    const src = img.getAttribute('src') ?? ''
    if (src) {
      const resolved = resolveImageSrc(src)
      if (resolved !== src) img.setAttribute('src', resolved)
    }
  })
  renderCellMath(root)
  return root.innerHTML
}

/**
 * Rendered GFM table replacing the markdown source while the selection is
 * elsewhere.
 *
 * 交互式网格编辑：点击单元格进入原地编辑（显示该格 markdown 原文），
 * Tab / Shift+Tab 切换单元格（末尾自动加行），Enter / Shift+Enter 上下移动，
 * Esc 或焦点离开整张表时把网格序列化回 markdown 源码。
 * 表格下方的工具条可增删行列，或点击「源码」显示 Markdown 源文本。
 */
export class TableWidget extends WidgetType {
  private editingCell: HTMLElement | null = null

  constructor(
    public from: number,
    public to: number,
    public source: string,
    public data: TableData,
  ) {
    super()
  }

  eq(other: WidgetType): boolean {
    return other instanceof TableWidget && other.from === this.from && other.source === this.source
  }

  private cellValue(row: number, col: number): string {
    if (row < 0) return this.data.headers[col] ?? ''
    return this.data.rows[row]?.[col] ?? ''
  }

  private setCellValue(row: number, col: number, value: string): void {
    if (row < 0) {
      if (col >= 0 && col < this.data.headers.length) this.data.headers[col] = value
      return
    }
    const r = this.data.rows[row]
    if (r && col >= 0 && col < r.length) r[col] = value
  }

  private makeCell(tag: 'th' | 'td', row: number, col: number, raw: string): HTMLElement {
    const cell = document.createElement(tag)
    cell.dataset.row = String(row)
    cell.dataset.col = String(col)
    cell.contentEditable = 'false'
    const align = this.data.aligns[col]
    if (align) cell.style.textAlign = align
    cell.innerHTML = cellHtml(raw)
    return cell
  }

  private captureCell(cell: HTMLElement): void {
    const row = Number(cell.dataset.row)
    const col = Number(cell.dataset.col)
    this.setCellValue(row, col, cell.textContent ?? '')
  }

  private beginEdit(cell: HTMLElement, wrap: HTMLElement): void {
    const row = Number(cell.dataset.row)
    const col = Number(cell.dataset.col)
    cell.contentEditable = 'true'
    cell.spellcheck = false
    cell.textContent = this.cellValue(row, col)
    this.editingCell = cell
    wrap.classList.add('editing')
    cell.focus()
    const doc = cell.ownerDocument
    const sel = doc.getSelection()
    if (sel) {
      const range = doc.createRange()
      range.selectNodeContents(cell)
      range.collapse(false)
      sel.removeAllRanges()
      sel.addRange(range)
    }
  }

  /** 结束当前单元格编辑：捕获原文并恢复渲染后的 HTML。 */
  private finishEditing(): void {
    const cell = this.editingCell
    if (!cell) return
    this.editingCell = null
    this.captureCell(cell)
    const row = Number(cell.dataset.row)
    const col = Number(cell.dataset.col)
    cell.innerHTML = cellHtml(this.cellValue(row, col))
    cell.contentEditable = 'false'
    const wrap = cell.closest('.md-table-widget') as HTMLElement | null
    wrap?.classList.remove('editing')
  }

  /** 把当前网格写回 markdown 源码（替换整张表）。 */
  private commit(wrap: HTMLElement): void {
    const view = EditorView.findFromDOM(wrap)
    if (!view) return
    const nextSource = serializeTable(this.data)
    if (nextSource === this.source) return
    const oldTo = this.to
    this.source = nextSource
    this.to = this.from + nextSource.length
    view.dispatch({ changes: { from: this.from, to: oldTo, insert: nextSource } })
  }

  private appendRowDom(wrap: HTMLElement): void {
    const rowIndex = this.data.rows.length
    this.data.rows.push(this.data.headers.map(() => ''))
    let tbody = wrap.querySelector('tbody')
    if (!tbody) {
      tbody = document.createElement('tbody')
      wrap.querySelector('table')?.appendChild(tbody)
    }
    const tr = document.createElement('tr')
    this.data.rows[rowIndex].forEach((_, c) => tr.appendChild(this.makeCell('td', rowIndex, c, '')))
    tbody.appendChild(tr)
  }

  private cellElements(wrap: HTMLElement): HTMLElement[] {
    return Array.from(wrap.querySelectorAll<HTMLElement>('th, td'))
  }

  private editCellAt(wrap: HTMLElement, row: number, col: number): void {
    this.finishEditing()
    const target = wrap.querySelector<HTMLElement>(`[data-row="${row}"][data-col="${col}"]`)
    if (target) this.beginEdit(target, wrap)
  }

  private moveCell(cell: HTMLElement, wrap: HTMLElement, dir: 1 | -1): void {
    const cells = this.cellElements(wrap)
    const idx = cells.indexOf(cell)
    if (idx < 0) return
    const next = cells[idx + dir]
    this.finishEditing()
    if (next) {
      this.beginEdit(next, wrap)
      return
    }
    if (dir === 1) {
      // 最后一个单元格按 Tab：追加一行并聚焦其第一格
      this.appendRowDom(wrap)
      const newRow = this.data.rows.length - 1
      this.editCellAt(wrap, newRow, 0)
    } else {
      this.beginEdit(cell, wrap)
    }
  }

  private moveRow(cell: HTMLElement, wrap: HTMLElement, dir: 1 | -1): void {
    const row = Number(cell.dataset.row)
    const col = Number(cell.dataset.col)
    const targetRow = row + dir
    if (targetRow < -1) return
    this.finishEditing()
    if (targetRow === -1) {
      this.editCellAt(wrap, -1, col)
      return
    }
    if (targetRow >= this.data.rows.length) this.appendRowDom(wrap)
    this.editCellAt(wrap, targetRow, col)
  }

  private runTool(action: string, wrap: HTMLElement): void {
    const view = EditorView.findFromDOM(wrap)
    if (action === 'source') {
      this.commit(wrap)
      if (view) {
        view.dispatch({ selection: { anchor: this.from } })
        view.focus()
      }
      return
    }
    if (action === 'add-row') {
      this.data.rows.push(this.data.headers.map(() => ''))
    } else if (action === 'add-col') {
      this.data.headers.push(`列 ${this.data.headers.length + 1}`)
      this.data.aligns.push(null)
      for (const row of this.data.rows) while (row.length < this.data.headers.length) row.push('')
    } else if (action === 'del-row') {
      if (!this.data.rows.length) return
      this.data.rows.pop()
    } else if (action === 'del-col') {
      if (this.data.headers.length <= 1) return
      this.data.headers.pop()
      this.data.aligns.pop()
      for (const row of this.data.rows) row.pop()
    } else {
      return
    }
    this.commit(wrap)
  }

  toDOM(): HTMLElement {
    const wrap = document.createElement('div')
    wrap.className = 'md-table-widget'
    wrap.dataset.tableFrom = String(this.from)

    const table = document.createElement('table')
    const thead = document.createElement('thead')
    const headRow = document.createElement('tr')
    this.data.headers.forEach((text, i) => headRow.appendChild(this.makeCell('th', -1, i, text)))
    thead.appendChild(headRow)
    table.appendChild(thead)

    if (this.data.rows.length) {
      const tbody = document.createElement('tbody')
      this.data.rows.forEach((row, r) => {
        const tr = document.createElement('tr')
        row.forEach((text, c) => tr.appendChild(this.makeCell('td', r, c, text)))
        tbody.appendChild(tr)
      })
      table.appendChild(tbody)
    }
    wrap.appendChild(table)

    const tools = document.createElement('div')
    tools.className = 'md-table-tools'
    tools.contentEditable = 'false'
    const toolDefs: [string, string, string][] = [
      ['add-row', '+ 行', '在末尾添加一行'],
      ['add-col', '+ 列', '在末尾添加一列'],
      ['del-row', '− 行', '删除最后一行'],
      ['del-col', '− 列', '删除最后一列'],
      ['source', '源码', '显示 Markdown 源码'],
    ]
    for (const [action, label, title] of toolDefs) {
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = 'md-table-tool'
      btn.dataset.action = action
      btn.textContent = label
      btn.title = title
      btn.tabIndex = -1
      tools.appendChild(btn)
    }
    wrap.appendChild(tools)

    wrap.addEventListener('mousedown', (e) => {
      const target = e.target as HTMLElement
      if (target.closest('.md-table-tools')) return
      const cell = target.closest('th, td') as HTMLElement | null
      if (cell && cell !== this.editingCell) e.preventDefault()
    })

    wrap.addEventListener('click', (e) => {
      const target = e.target as HTMLElement
      const tool = target.closest('.md-table-tool') as HTMLButtonElement | null
      if (tool) {
        e.preventDefault()
        this.finishEditing()
        this.runTool(tool.dataset.action ?? '', wrap)
        return
      }
      const cell = target.closest('th, td') as HTMLElement | null
      if (!cell) return
      if (target.closest('a')) e.preventDefault()
      if (cell !== this.editingCell) {
        this.finishEditing()
        this.beginEdit(cell, wrap)
      }
    })

    wrap.addEventListener('input', (e) => {
      const cell = (e.target as HTMLElement).closest?.('th, td') as HTMLElement | null
      if (cell && cell === this.editingCell) this.captureCell(cell)
    })

    wrap.addEventListener('focusout', (e) => {
      const cell = (e.target as HTMLElement).closest?.('th, td') as HTMLElement | null
      if (cell && cell === this.editingCell) this.finishEditing()
      const next = (e as FocusEvent).relatedTarget as Node | null
      if (!next || !wrap.contains(next)) this.commit(wrap)
    })

    wrap.addEventListener('keydown', (e) => {
      const cell = (e.target as HTMLElement).closest?.('th, td') as HTMLElement | null
      if (!cell || cell !== this.editingCell) return
      // 编辑单元格期间键盘事件不再冒泡给 CodeMirror / 全局快捷键
      e.stopPropagation()
      if (e.key === 'Tab') {
        e.preventDefault()
        this.moveCell(cell, wrap, e.shiftKey ? -1 : 1)
      } else if (e.key === 'Enter') {
        e.preventDefault()
        this.moveRow(cell, wrap, e.shiftKey ? -1 : 1)
      } else if (e.key === 'Escape') {
        e.preventDefault()
        const view = EditorView.findFromDOM(wrap)
        this.finishEditing()
        this.commit(wrap)
        view?.focus()
      }
    })

    return wrap
  }

  ignoreEvent(): boolean {
    return true
  }
}
