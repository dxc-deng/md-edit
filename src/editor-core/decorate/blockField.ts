import { Decoration, EditorView } from '@codemirror/view'
import type { DecorationSet } from '@codemirror/view'
import { StateEffect, StateField } from '@codemirror/state'
import type { EditorState } from '@codemirror/state'
import { syntaxTree } from '@codemirror/language'
import { DecorationsBuilder, type SpanRange } from './builder'
import { buildBlockReplacements, buildFrontMatterDecorations } from './block'
import { buildBlockMathDecorations } from './math'

export interface BlockDecorationData {
  decorations: DecorationSet
  /** Regions currently shown as rendered block math. */
  blockMathRanges: SpanRange[]
  /** All regions replaced wholesale by block widgets (math, tables, HR…). */
  replacedRanges: SpanRange[]
}

/** Effect that forces a rebuild (used once after view creation, when the initial parse exists). */
export const mdRefreshBlockDecorations = StateEffect.define<null>()

function buildBlockData(state: EditorState): BlockDecorationData {
  const tree = syntaxTree(state)
  const b = new DecorationsBuilder(state, tree, 0, state.doc.length)
  tree.iterate({
    from: 0,
    to: state.doc.length,
    enter(node) {
      if (node.name === 'FencedCode' || node.name === 'CodeBlock' || node.name === 'InlineCode') {
        b.codeRanges.push({ from: node.from, to: node.to })
      }
    },
  })
  buildFrontMatterDecorations(b)
  buildBlockMathDecorations(b)
  buildBlockReplacements(b)
  return {
    decorations: Decoration.set(b.ranges, true),
    blockMathRanges: b.blockMathRanges,
    replacedRanges: b.replacedRanges,
  }
}

/**
 * Block-level replace decorations (horizontal rules, setext underlines,
 * rendered math blocks) must be provided by a StateField — CodeMirror
 * forbids them from view plugins. Rebuilds on document changes, selection
 * changes and explicit refresh effects.
 */
export const mdBlockDecorations = StateField.define<BlockDecorationData>({
  create: buildBlockData,
  update(value, tr) {
    if (
      !tr.docChanged &&
      !tr.selection &&
      !tr.effects.some((e) => e.is(mdRefreshBlockDecorations))
    ) {
      return value
    }
    return buildBlockData(tr.state)
  },
  provide: (f) => EditorView.decorations.from(f, (v) => v.decorations),
})
