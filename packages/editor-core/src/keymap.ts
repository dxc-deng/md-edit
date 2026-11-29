import { EditorSelection } from '@codemirror/state'
import type { EditorState, TransactionSpec } from '@codemirror/state'
import type { EditorView, KeyBinding } from '@codemirror/view'
import { indentMore, indentLess } from '@codemirror/commands'
import { insertNewlineContinueMarkup, deleteMarkupBackward } from '@codemirror/lang-markdown'

/**
 * 三态智能包裹的纯事务构建（不依赖 EditorView，供测试与 toggleWrap 共用）：
 * 选区已处于标记内侧 → 去除两侧标记（取消）；选区自带完整标记 → 剥离；
 * 否则包裹。空选区插入成对标记并把光标停在中间（Typora 行为）。
 */
export function wrapTransactionSpec(state: EditorState, marker: string): TransactionSpec {
  return state.changeByRange((range) => {
    const doc = state.doc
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
    const text = doc.sliceString(range.from, range.to)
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
