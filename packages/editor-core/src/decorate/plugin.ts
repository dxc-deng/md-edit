import { Decoration } from '@codemirror/view'
import type { DecorationSet, EditorView, ViewUpdate } from '@codemirror/view'
import { ViewPlugin } from '@codemirror/view'
import { syntaxTree } from '@codemirror/language'
import { DecorationsBuilder } from './builder'
import { buildBlockDecorations } from './block'
import { buildInlineDecorations } from './inline'
import { buildInlineMathDecorations } from './math'
import { mdBlockDecorations } from './blockField'

/** Lines of context beyond the viewport that we still decorate. */
const VIEWPORT_MARGIN_LINES = 80

function buildDecorations(view: EditorView): DecorationSet {
  const state = view.state
  const doc = state.doc
  const visible = view.visibleRanges
  const first = visible.length ? visible[0].from : 0
  const last = visible.length ? visible[visible.length - 1].to : doc.length
  const from = doc.line(Math.max(1, doc.lineAt(first).number - VIEWPORT_MARGIN_LINES)).from
  const to = doc.line(Math.min(doc.lines, doc.lineAt(last).number + VIEWPORT_MARGIN_LINES)).to

  const tree = syntaxTree(state)
  const b = new DecorationsBuilder(state, tree, from, to, view)

  // Code ranges first — math scanning depends on them.
  tree.iterate({
    from,
    to,
    enter(node) {
      if (node.name === 'FencedCode' || node.name === 'CodeBlock' || node.name === 'InlineCode') {
        b.codeRanges.push({ from: node.from, to: node.to })
      }
    },
  })

  // Skip the regions the StateField side already renders as block math.
  b.blockMathRanges = state.field(mdBlockDecorations).blockMathRanges

  buildInlineMathDecorations(b, b.blockMathRanges)
  buildInlineDecorations(b)
  buildBlockDecorations(b)

  return Decoration.set(b.ranges, true)
}

class MdDecorationsPlugin {
  decorations: DecorationSet

  constructor(view: EditorView) {
    this.decorations = buildDecorations(view)
  }

  update(update: ViewUpdate) {
    // Freeze decoration updates during IME composition so Chinese/Japanese
    // input is never interrupted by replace-type decorations.
    if (update.view.composing) return
    if (update.docChanged || update.selectionSet || update.viewportChanged) {
      try {
        this.decorations = buildDecorations(update.view)
      } catch (e) {
        // 探针（临时）：装饰构建异常不能让 CM 销毁整个插件
        ;(globalThis as Record<string, unknown>).__decoErr = String(
          (e as Error)?.stack || e,
        )
        console.error('[md-edit] decoration build failed:', e)
      }
    }
  }
}

/**
 * The viewport-level WYSIWYG decoration plugin — inline syntax hiding,
 * text styling, image/math/checkbox widgets, quote & list & heading chrome.
 * (Block replacements live in the mdBlockDecorations StateField.)
 */
export const mdDecorations = ViewPlugin.fromClass(MdDecorationsPlugin, {
  decorations: (v) => v.decorations,
})
