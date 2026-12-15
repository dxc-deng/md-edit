import { EditorView, WidgetType } from '@codemirror/view'
import MarkdownIt from 'markdown-it'

export type TableAlign = 'left' | 'center' | 'right' | null

export interface TableData {
  headers: string[]
  /** One per column; null means unspecified (renderer default). */
  aligns: TableAlign[]
  rows: string[][]
}

const md = new MarkdownIt({ html: false, linkify: true, breaks: false })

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

function cellHtml(text: string): string {
  try {
    return md.renderInline(text)
  } catch {
    return text
  }
}

/**
 * Rendered GFM table replacing the markdown source while the selection is
 * elsewhere. Clicking the table reveals the source (Typora-style).
 */
export class TableWidget extends WidgetType {
  constructor(
    readonly from: number,
    readonly source: string,
    readonly data: TableData,
  ) {
    super()
  }

  eq(other: WidgetType): boolean {
    return other instanceof TableWidget && other.from === this.from && other.source === this.source
  }

  toDOM(): HTMLElement {
    const wrap = document.createElement('div')
    wrap.className = 'md-table-widget'

    const table = document.createElement('table')
    const thead = document.createElement('thead')
    const headRow = document.createElement('tr')
    this.data.headers.forEach((text, i) => {
      const th = document.createElement('th')
      const align = this.data.aligns[i]
      if (align) th.style.textAlign = align
      th.innerHTML = cellHtml(text)
      headRow.appendChild(th)
    })
    thead.appendChild(headRow)
    table.appendChild(thead)

    if (this.data.rows.length) {
      const tbody = document.createElement('tbody')
      for (const row of this.data.rows) {
        const tr = document.createElement('tr')
        row.forEach((text, i) => {
          const td = document.createElement('td')
          const align = this.data.aligns[i]
          if (align) td.style.textAlign = align
          td.innerHTML = cellHtml(text)
          tr.appendChild(td)
        })
        tbody.appendChild(tr)
      }
      table.appendChild(tbody)
    }

    wrap.appendChild(table)
    wrap.addEventListener('click', (e) => {
      const target = e.target as HTMLElement | null
      if (target?.closest('a')) e.preventDefault()
      const view = EditorView.findFromDOM(wrap)
      if (view) {
        view.dispatch({ selection: { anchor: this.from } })
        view.focus()
      }
    })
    return wrap
  }

  ignoreEvent(): boolean {
    return true
  }
}
