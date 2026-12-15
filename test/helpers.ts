import { EditorSelection, EditorState } from '@codemirror/state'
import { Decoration } from '@codemirror/view'
import type { DecorationSet, EditorView } from '@codemirror/view'
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language'
import type { Tree } from '@lezer/common'
import { markdownSupport } from '../src/editor-core/language'
import { DecorationsBuilder } from '../src/editor-core/decorate/builder'
import {
  buildBlockDecorations,
  buildBlockReplacements,
  buildFrontMatterDecorations,
} from '../src/editor-core/decorate/block'
import { buildInlineDecorations } from '../src/editor-core/decorate/inline'
import { buildBlockMathDecorations, buildInlineMathDecorations } from '../src/editor-core/decorate/math'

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

function collectCodeRanges(b: DecorationsBuilder, state: EditorState): void {
  b.tree.iterate({
    from: 0,
    to: state.doc.length,
    enter(node) {
      if (node.name === 'FencedCode' || node.name === 'CodeBlock' || node.name === 'InlineCode') {
        b.codeRanges.push({ from: node.from, to: node.to })
      }
    },
  })
}

/**
 * 按运行时的分层顺序构建全部装饰：StateField 侧（块级替换）→
 * 插件侧（行内/块级行装饰，跳过已被替换的区域）。
 * 等价于 plugin.ts + blockField.ts 的组合，但无 DOM 依赖。
 */
export function buildAll(state: EditorState): DecorationSet {
  const tree = parsedTree(state)

  // StateField 侧
  const field = new DecorationsBuilder(state, tree, 0, state.doc.length, {} as EditorView)
  collectCodeRanges(field, state)
  buildFrontMatterDecorations(field)
  buildBlockMathDecorations(field)
  buildBlockReplacements(field)

  // 插件侧
  const plugin = new DecorationsBuilder(state, tree, 0, state.doc.length, {} as EditorView)
  collectCodeRanges(plugin, state)
  plugin.blockMathRanges = field.blockMathRanges
  plugin.replacedRanges = field.replacedRanges
  buildInlineMathDecorations(plugin, plugin.replacedRanges)
  buildInlineDecorations(plugin)
  buildBlockDecorations(plugin)

  return Decoration.set([...field.ranges, ...plugin.ranges], true)
}

export interface Deco {
  from: number
  to: number
  kind: 'line' | 'mark' | 'hide' | 'widget'
  cls?: string
  widget?: string
  block?: boolean
}

export function collect(set: DecorationSet): Deco[] {
  const out: Deco[] = []
  const iter = set.iter()
  while (iter.value) {
    const v = iter.value as {
      widget?: { constructor: { name: string } }
      spec?: { class?: string }
      block?: boolean
    }
    if (iter.from === iter.to) {
      out.push({ from: iter.from, to: iter.to, kind: 'line', cls: v.spec?.class })
    } else if (v.widget) {
      out.push({ from: iter.from, to: iter.to, kind: 'widget', widget: v.widget.constructor.name, block: !!v.block })
    } else if (v.spec?.class) {
      out.push({ from: iter.from, to: iter.to, kind: 'mark', cls: v.spec.class })
    } else {
      out.push({ from: iter.from, to: iter.to, kind: 'hide', block: !!v.block })
    }
    iter.next()
  }
  return out
}
