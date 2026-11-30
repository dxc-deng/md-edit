import { EditorSelection, EditorState } from '@codemirror/state'
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language'
import type { Tree } from '@lezer/common'
import { markdownSupport } from '../src/editor-core/language'

/** 建一个已完整解析语法树的编辑状态（无 DOM 依赖）。 */
export function makeState(doc: string, anchor?: number, head?: number): EditorState {
  const state = EditorState.create({
    doc,
    extensions: [markdownSupport(), EditorState.allowMultipleSelections.of(true)],
    selection:
      anchor === undefined ? undefined : EditorSelection.single(anchor, head ?? anchor),
  })
  ensureSyntaxTree(state, state.doc.length, 5000)
  return state
}

export function parsedTree(state: EditorState): Tree {
  const tree = syntaxTree(state)
  if (tree.length < state.doc.length) {
    throw new Error(`syntax tree not fully parsed: ${tree.length}/${state.doc.length}`)
  }
  return tree
}
