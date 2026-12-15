import { Decoration } from '@codemirror/view'
import { BulletWidget, CheckboxWidget } from './widgets'
import { HRWidget } from './widgets'
import { TableWidget, parseTableSource } from './tableWidget'
import { MermaidWidget, isMermaidInfo } from './mermaidWidget'
import { FrontMatterWidget, detectFrontMatter } from './frontMatterWidget'
import type { DecorationsBuilder } from './builder'
import type { SyntaxNodeRef } from '@lezer/common'

const ATX_RE = /^ATXHeading([1-6])$/

/**
 * Block-level decorations (plugin side): heading typography, quote bars,
 * list markers, task checkboxes, code block styling, tables. Line classes
 * come from the syntax tree, so nested constructs (e.g. lists inside
 * quotes) stay correct without any hand-written parsing.
 *
 * Decorations that must span whole lines as *block* replacements (horizontal
 * rules, setext underlines, math blocks) live in buildBlockReplacements()
 * and are provided through a StateField instead — CodeMirror forbids block
 * replace decorations from view plugins.
 */
export function buildBlockDecorations(b: DecorationsBuilder): void {
  b.tree.iterate({
    from: b.from,
    to: b.to,
    enter(node) {
      // 容器节点（如从 0 开始的 Document）起点可能正好在替换区域起点上，
      // 不能因此跳过整棵子树；只剪枝真正位于被替换块内部的节点。
      if (node.name === 'Document') return
      // Regions replaced wholesale by the StateField side (tables, block math,
      // HR, setext underline, front matter) must not receive plugin decorations.
      if (b.inReplaced(node.from)) return false
      const atx = ATX_RE.exec(node.name)
      if (atx) {
        b.lineRange(node.from, node.to, `md-h${atx[1]}`)
        return
      }
      switch (node.name) {
        case 'Blockquote':
          b.lineRange(node.from, node.to, 'md-quote')
          return
        case 'QuoteMark': {
          const line = b.doc.lineAt(node.from)
          if (!b.lineTouched(line)) {
            b.replace(node.from, node.to, {})
          } else {
            b.mark(node.from, node.to, 'md-mark-dim')
          }
          return
        }
        case 'HeaderMark': {
          const parent = node.node.parent
          if (!parent || !ATX_RE.test(parent.name)) return
          const line = b.doc.lineAt(node.from)
          // `# …` — hide the hashes (plus one space) while the caret is elsewhere.
          if (!b.lineTouched(line)) {
            b.replace(node.from, b.swallowSpace(node.to), {})
          } else {
            b.mark(node.from, node.to, 'md-mark-dim')
          }
          return
        }
        case 'ListMark':
          handleListMark(b, node)
          return
        case 'TaskMarker':
          handleTaskMarker(b, node)
          return
        case 'FencedCode':
        case 'CodeBlock':
          b.lineRange(node.from, node.to, 'md-code')
          return
        case 'CodeMark': {
          // Dim the visible fences of code blocks (inline code is handled
          // by the inline layer).
          const parent = node.node.parent?.name
          if (parent === 'FencedCode' || parent === 'CodeBlock') {
            b.mark(node.from, node.to, 'md-mark-dim')
          }
          return
        }
        case 'CodeInfo':
          b.mark(node.from, node.to, 'md-mark-dim')
          return
        case 'Table':
          b.lineRange(node.from, node.to, 'md-table')
          return
      }
    },
  })
}

/**
 * Block replacements (StateField side). CodeMirror only allows block-level
 * replace decorations from a StateField, never from a view plugin.
 */
export function buildBlockReplacements(b: DecorationsBuilder): void {
  b.tree.iterate({
    from: b.from,
    to: b.to,
    enter(node) {
      switch (node.name) {
        case 'HorizontalRule':
          handleHorizontalRule(b, node)
          return
        case 'HeaderMark': {
          if (b.inReplaced(node.from)) return
          const parent = node.node.parent
          if (parent && parent.name.startsWith('SetextHeading')) {
            handleSetextUnderline(b, node, parent)
          }
          return
        }
        case 'Table':
          handleTable(b, node)
          return
        case 'FencedCode':
          handleFencedCode(b, node)
          return
      }
    },
  })
}

/** 文档开头的 YAML front matter：光标移开时渲染为元数据卡片。 */
export function buildFrontMatterDecorations(b: DecorationsBuilder): void {
  const fm = detectFrontMatter(b.state)
  if (!fm) return
  if (b.touches(fm.from, fm.to)) return
  if (!fm.body.trim()) return
  b.replace(fm.from, fm.to, {
    widget: new FrontMatterWidget(fm.from, fm.to, fm.body),
    block: true,
  })
}

function handleFencedCode(b: DecorationsBuilder, node: SyntaxNodeRef): void {
  if (b.inReplaced(node.from)) return
  const infoNode = node.node.getChild('CodeInfo')
  if (!infoNode) return
  const info = b.doc.sliceString(infoNode.from, infoNode.to)
  if (!isMermaidInfo(info)) return
  const first = b.doc.lineAt(node.from)
  const last = b.doc.lineAt(node.to)
  if (b.touches(first.from, last.to)) return
  const codeText = node.node.getChild('CodeText')
  const source = (codeText ? b.doc.sliceString(codeText.from, codeText.to) : '').replace(/\s+$/, '')
  if (!source.trim()) return
  b.replace(first.from, last.to, {
    widget: new MermaidWidget(first.from, last.to, source),
    block: true,
  })
}

function handleTable(b: DecorationsBuilder, node: SyntaxNodeRef): void {
  if (b.inReplaced(node.from)) return
  const first = b.doc.lineAt(node.from)
  const last = b.doc.lineAt(node.to)
  if (b.touches(first.from, last.to)) return
  const source = b.doc.sliceString(first.from, last.to)
  const data = parseTableSource(source)
  if (!data) return
  b.replace(first.from, last.to, {
    widget: new TableWidget(first.from, last.to, source, data),
    block: true,
  })
}

function handleSetextUnderline(
  b: DecorationsBuilder,
  node: SyntaxNodeRef,
  parent: import('@lezer/common').SyntaxNode,
): void {
  const line = b.doc.lineAt(node.from)
  // Style the text lines above the underline as the heading.
  const first = b.doc.lineAt(parent.from).number
  for (let n = first; n < line.number; n++) {
    b.line(n, parent.name.endsWith('1') ? 'md-h1' : 'md-h2')
  }
  if (!b.lineTouched(line)) {
    b.replace(line.from, line.to, { block: true })
  } else {
    b.mark(node.from, node.to, 'md-mark-dim')
  }
}

function handleListMark(b: DecorationsBuilder, node: SyntaxNodeRef): void {
  const item = node.node.parent
  const list = item?.parent
  const line = b.doc.lineAt(node.from)
  if (list && list.name === 'BulletList') {
    if (!b.lineTouched(line)) {
      b.replace(node.from, b.swallowSpace(node.to), { widget: new BulletWidget() })
    } else {
      b.mark(node.from, node.to, 'md-mark-dim')
    }
  } else {
    // Ordered markers stay visible (they carry meaning), just muted.
    b.mark(node.from, node.to, 'md-list-number')
  }
}

function handleTaskMarker(b: DecorationsBuilder, node: SyntaxNodeRef): void {
  const text = b.doc.sliceString(node.from, node.to)
  const checked = text !== '[ ]'
  const line = b.doc.lineAt(node.from)
  // Reveal the raw `[ ]` whenever the caret is on the line so it stays
  // typeable; otherwise replace it with a clickable checkbox.
  if (!b.lineTouched(line) && (text === '[ ]' || text === '[x]' || text === '[X]')) {
    b.replace(node.from, b.swallowSpace(node.to), {
      widget: new CheckboxWidget(b.pluginView, node.from, node.to, checked),
    })
  }
}

function handleHorizontalRule(b: DecorationsBuilder, node: SyntaxNodeRef): void {
  if (b.inReplaced(node.from)) return
  const line = b.doc.lineAt(node.from)
  if (!b.lineTouched(line)) {
    b.replace(line.from, line.to, { widget: new HRWidget(line.from), block: true })
  } else {
    b.mark(node.from, node.to, 'md-mark-dim')
  }
}
