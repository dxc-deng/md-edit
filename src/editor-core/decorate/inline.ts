import { Decoration } from '@codemirror/view'
import { ImageWidget, resolveImageSrc } from './widgets'
import { childrenOfType, type DecorationsBuilder } from './builder'
import type { SyntaxNodeRef } from '@lezer/common'

const IMAGE_RE = /^!\[([^\]]*)\]\(\s*([^)\s]+)(?:\s+"[^"]*")?\s*\)$/

/**
 * Inline-level decorations: hide markers (`**`, `~~`, backticks, link
 * brackets) and style the visible runs, except while the selection touches
 * the node — that's the Typora reveal rule.
 */
export function buildInlineDecorations(b: DecorationsBuilder): void {
  b.tree.iterate({
    from: b.from,
    to: b.to,
    enter(node) {
      // Container root (Document) may start at 0 inside a replaced region
      // (e.g. front matter at doc start) — never prune the whole subtree.
      if (node.name === 'Document') return
      // Inside a rendered block (math block, table, front matter, …) everything
      // is replaced wholesale by the StateField side — skip the whole subtree.
      if (b.inReplaced(node.from)) return false
      switch (node.name) {
        case 'StrongEmphasis':
          handleMarkedInline(b, node, 'md-strong', 'EmphasisMark')
          return
        case 'Emphasis':
          handleMarkedInline(b, node, 'md-em', 'EmphasisMark')
          return
        case 'Strikethrough':
          handleMarkedInline(b, node, 'md-strike', 'StrikethroughMark')
          return
        case 'InlineCode':
          handleInlineCode(b, node)
          return
        case 'Highlight':
          handleMarkedInline(b, node, 'md-highlight', 'HighlightMark')
          return
        case 'Link':
          handleLink(b, node)
          return
        case 'Image':
          handleImage(b, node)
          return
        case 'URL':
        case 'Autolink':
          b.mark(node.from, node.to, 'md-link')
          return
      }
    },
  })
}

function handleMarkedInline(b: DecorationsBuilder, node: SyntaxNodeRef, cls: string, markType: string): void {
  const marks = childrenOfType(node, markType)
  if (b.touches(node.from, node.to) || marks.length < 2) {
    // Revealed: show raw syntax, style only the content between the marks.
    if (marks.length >= 2) {
      b.mark(marks[0].to, marks[marks.length - 1].from, cls)
    } else {
      b.mark(node.from, node.to, cls)
    }
    return
  }
  for (const m of marks) b.add(m.from, m.to, Decoration.replace({}))
  b.mark(node.from, node.to, cls)
}

function handleInlineCode(b: DecorationsBuilder, node: SyntaxNodeRef): void {
  const marks = childrenOfType(node, 'CodeMark')
  if (b.touches(node.from, node.to) || marks.length < 2) {
    if (marks.length >= 2) b.mark(marks[0].to, marks[marks.length - 1].from, 'md-inline-code')
    return
  }
  for (const m of marks) b.add(m.from, m.to, Decoration.replace({}))
  b.mark(node.from, node.to, 'md-inline-code')
}

function handleLink(b: DecorationsBuilder, node: SyntaxNodeRef): void {
  const marks = childrenOfType(node, 'LinkMark')
  if (!marks.length) return
  // Only inline links `[text](url)` get the hiding treatment; reference
  // links and bare autolinks render as-is, just colored.
  const aroundMark = marks.find((m) => b.textAt(m.from, 2) === '](')
  if (!aroundMark || b.touches(node.from, node.to)) {
    b.mark(node.from, node.to, 'md-link')
    return
  }
  const open = marks[0]
  if (b.textAt(open.from) === '[') b.add(open.from, open.to, Decoration.replace({}))
  const last = marks[marks.length - 1]
  b.replace(aroundMark.from, Math.max(aroundMark.to, last.to), {})
  b.mark(open.to, aroundMark.from, 'md-link')
}

function handleImage(b: DecorationsBuilder, node: SyntaxNodeRef): void {
  const singleLine = b.doc.lineAt(node.from).number === b.doc.lineAt(node.to).number
  if (b.touches(node.from, node.to) || !singleLine) return
  const text = b.doc.sliceString(node.from, node.to)
  const m = IMAGE_RE.exec(text)
  if (!m) return
  b.replace(node.from, node.to, {
    widget: new ImageWidget(b.pluginView, node.from, m[2], m[1], resolveImageSrc(m[2])),
  })
}
