import { EditorSelection } from '@codemirror/state'
import type { EditorState, Text, TransactionSpec } from '@codemirror/state'
import type { EditorView, KeyBinding } from '@codemirror/view'
import { indentMore, indentLess } from '@codemirror/commands'
import { insertNewlineContinueMarkup, deleteMarkupBackward } from '@codemirror/lang-markdown'

/** 统计紧邻 `pos` 一侧连续 `*` 的数量（用于区分 `*斜体*` 与 `**粗体**`）。 */
function starRun(doc: Text, pos: number, dir: 1 | -1): number {
  const win = 32
  if (dir < 0) {
    const s = doc.sliceString(Math.max(0, pos - win), pos)
    let n = 0
    for (let i = s.length - 1; i >= 0 && s[i] === '*'; i--) n++
    return n
  }
  const s = doc.sliceString(pos, Math.min(doc.length, pos + win))
  let n = 0
  for (let i = 0; i < s.length && s[i] === '*'; i++) n++
  return n
}

/**
 * 三态智能包裹的纯事务构建（不依赖 EditorView，供测试与 toggleWrap 共用）：
 * 选区已处于标记内侧 → 去除两侧标记（取消）；选区自带完整标记 → 剥离；
 * 否则包裹。空选区插入成对标记并把光标停在中间（Typora 行为）。
 */
export function wrapTransactionSpec(state: EditorState, marker: string): TransactionSpec {
  return state.changeByRange((range) => {
    const doc = state.doc
    const text = doc.sliceString(range.from, range.to)

    if (marker === '*') {
      // `*` 与 `**` 共享字符：按两侧连续星号数量判断斜体状态，
      // 避免把 `**粗体**` 误判成斜体（以及把粗体误操作成斜体）。
      const runBefore = starRun(doc, range.from, -1)
      const runAfter = starRun(doc, range.to, 1)
      const italicActive = runBefore % 2 === 1 && runAfter % 2 === 1
      if (italicActive) {
        return {
          changes: [
            { from: range.to, to: range.to + 1 },
            { from: range.from - 1, to: range.from },
          ],
          range: EditorSelection.range(range.from - 1, range.to - 1),
        }
      }
      const boldMarked = text.startsWith('**') && text.endsWith('**') && text.length >= 4
      if (!boldMarked && text.length >= 2 && text.startsWith('*') && text.endsWith('*')) {
        const inner = text.slice(1, text.length - 1)
        return {
          changes: { from: range.from, to: range.to, insert: inner },
          range: EditorSelection.range(range.from, range.from + inner.length),
        }
      }
      return {
        changes: { from: range.from, to: range.to, insert: '*' + text + '*' },
        range: range.empty
          ? EditorSelection.cursor(range.from + 1)
          : EditorSelection.range(range.from + 1, range.to + 1),
      }
    }

    const before = doc.sliceString(Math.max(0, range.from - marker.length), range.from)
    const after = doc.sliceString(range.to, Math.min(doc.length, range.to + marker.length))
    // 选区紧贴两侧标记（渲染态选中的是内层文字）→ 移除两侧标记 = 取消
    if (range.from >= marker.length && before === marker && after === marker) {
      return {
        changes: [
          { from: range.to, to: range.to + marker.length },
          { from: range.from - marker.length, to: range.from },
        ],
        range: EditorSelection.range(range.from - marker.length, range.to - marker.length),
      }
    }
    // 选区自带完整标记 → 剥离
    if (text.length >= marker.length * 2 && text.startsWith(marker) && text.endsWith(marker)) {
      const inner = text.slice(marker.length, text.length - marker.length)
      return {
        changes: { from: range.from, to: range.to, insert: inner },
        range: EditorSelection.range(range.from, range.from + inner.length),
      }
    }
    // 包裹
    return {
      changes: { from: range.from, to: range.to, insert: marker + text + marker },
      range: range.empty
        ? EditorSelection.cursor(range.from + marker.length)
        : EditorSelection.range(range.from + marker.length, range.to + marker.length),
    }
  })
}

/** 对 view 应用三态包裹（快捷键与选区工具条共用）。 */
export function toggleWrap(view: EditorView, marker: string): boolean {
  view.dispatch({ ...wrapTransactionSpec(view.state, marker), scrollIntoView: true })
  return true
}

/** 选区是否恰好被 marker 包在内侧（用于工具条按钮的选中态）。 */
export function isWrappedBy(view: EditorView, marker: string): boolean {
  const sel = view.state.selection.main
  if (sel.empty) return false
  const doc = view.state.doc
  if (marker === '*' || marker === '**') {
    const runBefore = starRun(doc, sel.from, -1)
    const runAfter = starRun(doc, sel.to, 1)
    if (marker === '*') return runBefore % 2 === 1 && runAfter % 2 === 1
    return runBefore >= 2 && runAfter >= 2
  }
  if (sel.from < marker.length) return false
  return (
    doc.sliceString(sel.from - marker.length, sel.from) === marker &&
    doc.sliceString(sel.to, Math.min(doc.length, sel.to + marker.length)) === marker
  )
}

/** 选区是否在行内链接的内侧（[文字](…)），用于链接按钮选中态。 */
export function isInsideLink(view: EditorView): boolean {
  const sel = view.state.selection.main
  if (sel.empty) return false
  const doc = view.state.doc
  return (
    doc.sliceString(Math.max(0, sel.from - 1), sel.from) === '[' &&
    doc.sliceString(sel.to, Math.min(doc.length, sel.to + 2)) === ']('
  )
}

const LIST_LINE_RE = /^(\s*)([-*+]|\d{1,9}[.)])(\s)(\[[ xX]\]\s)?/

/** Indent / outdent the list item the caret is on by two spaces. */
function indentListItem(view: EditorView, dir: 1 | -1): boolean {
  const line = view.state.doc.lineAt(view.state.selection.main.head)
  const m = LIST_LINE_RE.exec(line.text)
  if (!m) return false
  if (dir === 1) {
    view.dispatch({
      changes: { from: line.from, to: line.from, insert: '  ' },
      selection: { anchor: view.state.selection.main.head + 2 },
    })
    return true
  }
  const remove = Math.min(2, m[1].length)
  if (remove === 0) return false
  view.dispatch({
    changes: { from: line.from, to: line.from + remove },
    selection: { anchor: Math.max(line.from, view.state.selection.main.head - remove) },
  })
  return true
}

function mdTab(view: EditorView): boolean {
  if (indentListItem(view, 1)) return true
  return indentMore(view)
}

function mdShiftTab(view: EditorView): boolean {
  if (indentListItem(view, -1)) return true
  return indentLess(view)
}

export const mdKeymap: KeyBinding[] = [
  { key: 'Mod-b', run: (v) => toggleWrap(v, '**'), preventDefault: true },
  { key: 'Mod-i', run: (v) => toggleWrap(v, '*'), preventDefault: true },
  { key: 'Enter', run: insertNewlineContinueMarkup },
  { key: 'Backspace', run: deleteMarkupBackward },
  { key: 'Tab', run: mdTab },
  { key: 'Shift-Tab', run: mdShiftTab },
]
