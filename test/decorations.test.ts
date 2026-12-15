import { describe, expect, it } from 'vitest'
import { buildAll, collect, makeState } from './helpers'

const decorationsOf = (doc: string, anchor?: number, head?: number) => collect(buildAll(makeState(doc, anchor, head)))

describe('块级装饰', () => {
  it('ATX 标题：行级样式 + 光标在别处时隐藏 #', () => {
    const decos = decorationsOf('# 标题\n正文', 6)
    expect(decos).toContainEqual({ from: 0, to: 0, kind: 'line', cls: 'md-h1' })
    expect(decos.some((d) => d.kind === 'hide' && d.from === 0 && d.to === 2)).toBe(true)
  })

  it('ATX 标题：光标在行内时 # 显示为弱化标记（不加隐藏替换）', () => {
    const decos = decorationsOf('# 标题\n正文', 0)
    expect(decos.some((d) => d.kind === 'hide' && d.from === 0 && d.to === 2)).toBe(false)
    expect(decos.some((d) => d.kind === 'mark' && d.cls === 'md-mark-dim' && d.from === 0 && d.to === 1)).toBe(true)
  })

  it('引用：行级样式 + QuoteMark 隐藏（光标不在该行）', () => {
    const decos = decorationsOf('> 引用内容\n\n正文', 9)
    expect(decos.some((d) => d.kind === 'line' && d.cls === 'md-quote')).toBe(true)
    expect(decos.some((d) => d.kind === 'hide' && d.from === 0 && d.to === 1)).toBe(true)
  })

  it('任务列表：复选控件 + 圆点控件', () => {
    const decos = decorationsOf('- [ ] 任务\n\n', 9)
    expect(decos.some((d) => d.kind === 'widget' && d.widget === 'CheckboxWidget')).toBe(true)
    expect(decos.some((d) => d.kind === 'widget' && d.widget === 'BulletWidget')).toBe(true)
  })

  it('表格（GFM）逐行样式', () => {
    const decos = decorationsOf('| a | b |\n| - | - |\n| 1 | 2 |\n', 0)
    expect(decos.filter((d) => d.kind === 'line' && d.cls === 'md-table').length).toBe(3)
  })

  it('代码块行级样式', () => {
    const decos = decorationsOf('```js\nconst a = 1\n```\n', 0)
    expect(decos.some((d) => d.kind === 'line' && d.cls === 'md-code')).toBe(true)
  })

  it('水平分割线：光标在别处 → 块级替换 HRWidget', () => {
    const decos = decorationsOf('a\n\n---\n\nb', 0)
    expect(decos.some((d) => d.kind === 'widget' && d.widget === 'HRWidget' && d.block)).toBe(true)
  })

  it('Setext 标题：上行为标题样式，下划线行在光标别处时隐藏', () => {
    const decos = decorationsOf('Setext\n===\n', 0)
    expect(decos.some((d) => d.kind === 'line' && d.cls === 'md-h1')).toBe(true)
    expect(decos.some((d) => d.kind === 'hide' && d.from === 7 && d.to === 10 && d.block)).toBe(true)
  })
})

describe('行内装饰（语法显隐）', () => {
  it('加粗：光标在别处 → 隐藏两侧 ** 并给全文样式', () => {
    const decos = decorationsOf('a **b** c', 8)
    const hides = decos.filter((d) => d.kind === 'hide').map((d) => ({ from: d.from, to: d.to }))
    expect(hides).toEqual([
      { from: 2, to: 4 },
      { from: 5, to: 7 },
    ])
    expect(decos.some((d) => d.kind === 'mark' && d.cls === 'md-strong')).toBe(true)
  })

  it('加粗：光标在内部 → 语法显示、仅内容区样式', () => {
    const decos = decorationsOf('a **b** c', 4)
    expect(decos.filter((d) => d.kind === 'hide')).toHaveLength(0)
    expect(decos.some((d) => d.kind === 'mark' && d.cls === 'md-strong' && d.from === 4 && d.to === 5)).toBe(true)
  })

  it('删除线与高亮', () => {
    // 光标在两个空格之间（6）：strike 节点 [0,5]、highlight 节点 [7,12] 都不 reveal
    const decos = decorationsOf('~~s~~  ==h==', 6)
    expect(decos.some((d) => d.kind === 'mark' && d.cls === 'md-strike')).toBe(true)
    expect(decos.some((d) => d.kind === 'mark' && d.cls === 'md-highlight')).toBe(true)
    expect(decos.filter((d) => d.kind === 'hide')).toHaveLength(4) // ~~ ×2 + == ×2
  })

  it('行内代码：隐藏反引号，整体样式覆盖节点范围', () => {
    const decos = decorationsOf('`c`\n\nx', 6)
    expect(decos.filter((d) => d.kind === 'hide')).toHaveLength(2)
    // 未 reveal 时样式标记覆盖整个节点（反引号位于隐藏替换之下）
    expect(decos.some((d) => d.kind === 'mark' && d.cls === 'md-inline-code' && d.from === 0 && d.to === 3)).toBe(true)
  })

  it('链接：隐藏括号与 URL，保留文字样式', () => {
    const decos = decorationsOf('[t](u)\n\nx', 9)
    expect(decos.some((d) => d.kind === 'hide' && d.from === 0 && d.to === 1)).toBe(true)
    expect(decos.some((d) => d.kind === 'hide' && d.from === 2 && d.to === 6)).toBe(true)
    expect(decos.some((d) => d.kind === 'mark' && d.cls === 'md-link' && d.from === 1 && d.to === 2)).toBe(true)
  })

  it('图片：光标不在图片行 → ImageWidget；在行内 → 原文可见', () => {
    const decos = decorationsOf('x\n\n![alt](img.png)', 0)
    expect(decos.some((d) => d.kind === 'widget' && d.widget === 'ImageWidget')).toBe(true)
    const revealed = decorationsOf('x\n\n![alt](img.png)', 14)
    expect(revealed.some((d) => d.kind === 'widget' && d.widget === 'ImageWidget')).toBe(false)
  })
})

describe('公式渲染', () => {
  it('行内公式 $x$ → MathWidget（光标别处）', () => {
    const decos = decorationsOf('a $x$ b', 0)
    expect(decos.some((d) => d.kind === 'widget' && d.widget === 'MathWidget')).toBe(true)
  })

  it('块级公式 $$…$$ → 块级 MathBlockWidget', () => {
    const decos = decorationsOf('$$\n\\frac{1}{2}\n$$\n\nb', 18)
    expect(decos.some((d) => d.kind === 'widget' && d.widget === 'MathBlockWidget' && d.block)).toBe(true)
  })

  it('代码围栏内不渲染公式', () => {
    const decos = decorationsOf('```\n$x$\n```\n', 0)
    expect(decos.some((d) => d.kind === 'widget' && d.widget === 'MathWidget')).toBe(false)
  })

  it('行内代码内不渲染公式', () => {
    const decos = decorationsOf('`$y$`', 5)
    expect(decos.some((d) => d.kind === 'widget' && d.widget === 'MathWidget')).toBe(false)
  })
})

describe('装饰集合合法性', () => {
  it('综合文档可排序构建且不重叠块级替换', () => {
    const doc = [
      '# 标题',
      '',
      '段落 **粗** ~~删~~ `码` [链接](u) ==亮==',
      '',
      '- [ ] 任务',
      '- 普通项',
      '',
      '> 引用',
      '',
      '```js',
      'const x = 1',
      '```',
      '',
      '| a | b |',
      '| - | - |',
      '| 1 | 2 |',
      '',
      '---',
      '',
      '行内 $E=mc^2$ 与块公式：',
      '',
      '$$',
      '\\int_0^1 x dx',
      '$$',
      '',
      '![img](p.png)',
    ].join('\n')
    const set = buildAll(makeState(doc, 0))
    const blocks = collect(set).filter((d) => d.kind === 'widget' && d.block)
    expect(blocks.length).toBeGreaterThan(0)
    // 块级替换范围不重叠
    const sorted = [...blocks].sort((a, b) => a.from - b.from)
    for (let i = 1; i < sorted.length; i++) {
      expect(sorted[i].from).toBeGreaterThanOrEqual(sorted[i - 1].to)
    }
  })
})
