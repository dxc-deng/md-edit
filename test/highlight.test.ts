import { describe, expect, it } from 'vitest'
import { GFM, parser } from '@lezer/markdown'
import { highlightInlineParser } from '../src/editor-core/highlight'

// 与 language.ts 相同的注册方式：defineNodes + parseInline
const p = parser.configure([
  { defineNodes: [{ name: 'Highlight' }, { name: 'HighlightMark' }], parseInline: [highlightInlineParser] },
  GFM,
])

function collect(src: string) {
  const nodes: Array<{ name: string; from: number; to: number }> = []
  p.parse(src).iterate({
    enter: (n) => {
      nodes.push({ name: n.name, from: n.from, to: n.to })
    },
  })
  return nodes
}

describe('==高亮== 自定义解析器', () => {
  it('解析出 Highlight 及两侧 HighlightMark', () => {
    const src = '这是 ==高亮== 文本'
    const nodes = collect(src)
    const hl = nodes.filter((n) => n.name === 'Highlight')
    expect(hl).toHaveLength(1)
    expect(src.slice(hl[0].from, hl[0].to)).toBe('==高亮==')
    expect(nodes.filter((n) => n.name === 'HighlightMark')).toHaveLength(2)
  })

  it('空内容 ==== 不解析（避免误吞正文等号）', () => {
    expect(collect('a ==== b').some((n) => n.name === 'Highlight')).toBe(false)
  })

  it('未闭合 ==abc 不解析（原文保留）', () => {
    expect(collect('未闭合 ==abc').some((n) => n.name === 'Highlight')).toBe(false)
  })

  it('行内代码内不解析', () => {
    const nodes = collect('`==x==`')
    expect(nodes.some((n) => n.name === 'Highlight')).toBe(false)
    expect(nodes.some((n) => n.name === 'InlineCode')).toBe(true)
  })

  it('与 GFM 共存（加粗 + 高亮同段）', () => {
    const nodes = collect('**粗** 与 ==亮==')
    expect(nodes.some((n) => n.name === 'StrongEmphasis')).toBe(true)
    expect(nodes.some((n) => n.name === 'Highlight')).toBe(true)
  })
})
