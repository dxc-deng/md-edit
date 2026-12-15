/**
 * 格式 / 插入命令的纯事务构建（可无 DOM 测试）与 EditorView 包装。
 * 供命令面板与快捷键复用；所有操作只改 markdown 源文本，不直接碰 DOM。
 */
import type { EditorState, Line, TransactionSpec } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { toggleWrap } from './editor-core/keymap'

const ATX_RE = /^(\s{0,3})(#{1,6})\s+/
const BULLET_RE = /^(\s*)[-*+]\s+(?!\[[ xX]\])/
const ORDERED_RE = /^(\s*)\d{1,9}\.\s+/
const TASK_RE = /^(\s*)[-*+]\s+\[[ xX]\]\s+/
const QUOTE_RE = /^(\s*)>\s?/
const ANY_LIST_RE = /^(\s*)(?:[-*+]\s+(?:\[[ xX]\]\s+)?|\d{1,9}\.\s+)/

export type PrefixKind = 'bullet' | 'ordered' | 'task' | 'quote'

export interface TextChange {
  from: number
  to?: number
  insert: string
}

interface RangeLine extends Line {}

function rangeLines(state: EditorState): RangeLine[] {
  const sel = state.selection.main
  const first = state.doc.lineAt(sel.from).number
  const last = state.doc.lineAt(sel.to).number
  const lines: RangeLine[] = []
  for (let n = first; n <= last; n++) lines.push(state.doc.line(n))
  return lines
}

function mappedSelection(
  state: EditorState,
  changes: TextChange[],
): { changes: TextChange[]; selection: { anchor: number; head: number } } {
  const cs = state.changes(changes)
  const sel = state.selection.main
  if (sel.empty) {
    // 光标：行首插入前缀后落到前缀之后，便于继续输入
    const head = cs.mapPos(sel.head, 1)
    return { changes, selection: { anchor: head, head } }
  }
  // 选区：起止点分别向前/向后取值，使整行选区仍覆盖完整行（含新前缀）
  const start = Math.min(sel.anchor, sel.head)
  const end = Math.max(sel.anchor, sel.head)
  const newStart = cs.mapPos(start, -1)
  const newEnd = cs.mapPos(end, 1)
  return sel.anchor <= sel.head
    ? { changes, selection: { anchor: newStart, head: newEnd } }
    : { changes, selection: { anchor: newEnd, head: newStart } }
}

/**
 * 标题命令：行首加/改/去 ATX 标题前缀（同一级别再执行一次 = 取消标题）。
 */
export function toggleHeadingSpec(state: EditorState, level: number): TransactionSpec {
  const sel = state.selection.main
  const line = state.doc.lineAt(sel.head)
  const m = ATX_RE.exec(line.text)
  const target = '#'.repeat(level) + ' '
  let from = line.from
  let to = line.from
  let insert = target
  if (m) {
    from = line.from
    to = line.from + m[0].length
    insert = m[2].length === level ? '' : m[1] + target
  }
  const changes = [{ from, to, insert }]
  const cs = state.changes(changes)
  return {
    changes,
    selection: { anchor: cs.mapPos(sel.anchor, 1), head: cs.mapPos(sel.head, 1) },
    scrollIntoView: true,
  }
}

/**
 * 行前缀命令：无序 / 有序 / 任务列表、引用。
 * 选中的非空行若都已带同类前缀则移除；否则统一替换为目标准前缀（保留缩进）。
 */
export function toggleLinePrefixSpec(state: EditorState, kind: PrefixKind): TransactionSpec {
  const lines = rangeLines(state)
  const nonEmpty = lines.filter((l) => l.text.trim() !== '')
  if (!nonEmpty.length) return {}

  const pattern =
    kind === 'bullet'
      ? BULLET_RE
      : kind === 'ordered'
        ? ORDERED_RE
        : kind === 'task'
          ? TASK_RE
          : QUOTE_RE
  const allMatch = nonEmpty.every((l) => pattern.test(l.text))
  const changes: TextChange[] = []

  const prefixFor = (idx: number): string => {
    switch (kind) {
      case 'bullet':
        return '- '
      case 'task':
        return '- [ ] '
      case 'quote':
        return '> '
      case 'ordered':
        return `${idx + 1}. `
    }
  }

  nonEmpty.forEach((line, idx) => {
    const m = pattern.exec(line.text)
    if (allMatch) {
      if (m) changes.push({ from: line.from, to: line.from + m[0].length, insert: m[1] ?? '' })
      return
    }
    // 移除已有的同类/竞争前缀，再换目标前缀（保留行首缩进）
    const existing = kind === 'quote' ? QUOTE_RE.exec(line.text) : ANY_LIST_RE.exec(line.text)
    if (existing) {
      const indent = existing[1] ?? ''
      changes.push({
        from: line.from,
        to: line.from + existing[0].length,
        insert: indent + prefixFor(idx),
      })
      return
    }
    if (kind !== 'quote') {
      const heading = ATX_RE.exec(line.text)
      if (heading) {
        changes.push({
          from: line.from,
          to: line.from + heading[0].length,
          insert: prefixFor(idx),
        })
        return
      }
    }
    const indentMatch = /^\s*/.exec(line.text)
    const indent = indentMatch ? indentMatch[0] : ''
    changes.push({
      from: line.from + indent.length,
      to: line.from + indent.length,
      insert: prefixFor(idx),
    })
  })

  if (!changes.length) return {}
  return { ...mappedSelection(state, changes), scrollIntoView: true }
}

/**
 * 块级插入：把 block 插到当前行位置，前后补空行。
 * `cursorRel` 相对 block 起点的光标偏移；缺省落在 block 之后。
 */
export function insertBlockSpec(state: EditorState, block: string, cursorRel?: number): TransactionSpec {
  const sel = state.selection.main
  const line = state.doc.lineAt(sel.from)
  const empty = line.text.trim() === ''
  const lead = empty || line.from === 0 ? '' : '\n'
  const trail = empty ? '\n' : '\n\n'
  const insert = lead + block + trail
  const base = line.from + lead.length
  const cursor = cursorRel !== undefined ? base + cursorRel : base + block.length + 1
  return {
    changes: { from: line.from, to: empty ? line.to : line.from, insert },
    selection: { anchor: cursor },
    scrollIntoView: true,
  }
}

/**
 * 围栏块（代码块 / 公式块）：空选区在空行时插入空围栏并把光标放中间；
 * 其余情况用围栏行包住选中（或光标所在）的行，保留选区。
 */
export function wrapFenceSpec(state: EditorState, fence: string): TransactionSpec {
  const sel = state.selection.main
  if (sel.empty) {
    const line = state.doc.lineAt(sel.from)
    if (line.text.trim() === '') {
      return insertBlockSpec(state, `${fence}\n\n${fence}`, fence.length + 1)
    }
  }
  const first = state.doc.lineAt(sel.from)
  const last = state.doc.lineAt(sel.to)
  const changes = [
    { from: first.from, to: first.from, insert: fence + '\n' },
    { from: last.to, to: last.to, insert: '\n' + fence },
  ]
  const cs = state.changes(changes)
  if (sel.empty) {
    return { changes, selection: { anchor: cs.mapPos(sel.head, 1) }, scrollIntoView: true }
  }
  const start = Math.min(sel.anchor, sel.head)
  const end = Math.max(sel.anchor, sel.head)
  const newStart = cs.mapPos(start, 1)
  const newEnd = cs.mapPos(end, -1)
  return {
    changes,
    selection: sel.anchor <= sel.head ? { anchor: newStart, head: newEnd } : { anchor: newEnd, head: newStart },
    scrollIntoView: true,
  }
}

// ---------- 模板常量 ----------

export const TABLE_SNIPPET = '| 列 1 | 列 2 | 列 3 |\n| --- | --- | --- |\n|  |  |  |'
/** TABLE_SNIPPET 中第一格文字“列 1”的起始偏移（让表格立即以源码态可编辑） */
export const TABLE_CURSOR = 2
export const CODE_FENCE = '```'
export const MATH_FENCE = '$$'

// ---------- EditorView 包装 ----------

export function runSpec(view: EditorView, spec: TransactionSpec): void {
  view.dispatch(spec)
  view.focus()
}

export function applyHeading(view: EditorView, level: number): void {
  runSpec(view, toggleHeadingSpec(view.state, level))
}

export function applyLinePrefix(view: EditorView, kind: PrefixKind): void {
  runSpec(view, toggleLinePrefixSpec(view.state, kind))
}

export function insertTable(view: EditorView): void {
  runSpec(view, insertBlockSpec(view.state, TABLE_SNIPPET, TABLE_CURSOR))
}

export function insertRule(view: EditorView): void {
  runSpec(view, insertBlockSpec(view.state, '---'))
}

export function insertCodeBlock(view: EditorView): void {
  runSpec(view, wrapFenceSpec(view.state, CODE_FENCE))
}

export function insertMathBlock(view: EditorView): void {
  runSpec(view, wrapFenceSpec(view.state, MATH_FENCE))
}

export function wrapInline(view: EditorView, marker: string): void {
  toggleWrap(view, marker)
  view.focus()
}
