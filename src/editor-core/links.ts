import type { EditorState } from '@codemirror/state'
import type { SyntaxNode } from '@lezer/common'
import { syntaxTree } from '@codemirror/language'

/**
 * 返回文档位置 `pos` 处链接的目标 URL（行内链接 / 自动链接 / 裸 URL）。
 * 无链接时返回 null。用于 Ctrl+点击打开链接。
 */
export function linkAtPos(state: EditorState, pos: number): string | null {
  const tree = syntaxTree(state)
  let node: SyntaxNode | null = tree.resolveInner(pos, 1)
  while (node && node.name !== 'Link' && node.name !== 'Autolink' && node.name !== 'URL') {
    node = node.parent
  }
  if (!node) return null
  const doc = state.doc
  if (node.name === 'URL') {
    return doc.sliceString(node.from, node.to) || null
  }
  const urlChild = node.getChild('URL')
  if (urlChild) return doc.sliceString(urlChild.from, urlChild.to) || null
  if (node.name === 'Autolink') {
    const text = doc.sliceString(node.from, node.to)
    const m = /^<([^>]+)>$/.exec(text)
    return m ? m[1] : text
  }
  const src = doc.sliceString(node.from, node.to)
  const m = /\]\(\s*<?([^)\s>]+)>?/.exec(src)
  return m ? m[1] : null
}
