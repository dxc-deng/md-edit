import { describe, expect, it } from 'vitest'
import { detectFrontMatter } from '../src/editor-core/decorate/frontMatterWidget'
import { getOutline } from '../src/editor-core/outline'
import { buildAll, collect, makeState } from './helpers'

const DOC = ['---', 'title: 示例文档', 'tags: [a, b]', '---', '', '# 正文', '', '内容'].join('\n')
const FM_END = DOC.indexOf('\n\n# 正文')

describe('YAML front matter', () => {
  it('detectFrontMatter 识别开头的 --- 块并返回内容', () => {
    const fm = detectFrontMatter(makeState(DOC))
    expect(fm).not.toBeNull()
    expect(fm!.from).toBe(0)
    expect(fm!.to).toBe(FM_END)
    expect(fm!.body).toBe('title: 示例文档\ntags: [a, b]')
  })

  it('不在文档开头 / 未闭合 / 过短时不识别', () => {
    expect(detectFrontMatter(makeState('a\n\n---\nb: 1\n---'))).toBeNull()
    expect(detectFrontMatter(makeState('---\ntitle: x\n\n正文'))).toBeNull()
    expect(detectFrontMatter(makeState('---\n---'))).toBeNull()
    expect(detectFrontMatter(makeState('---\n...\n'))).toBeNull()
  })

  it('支持 ... 作为结束行', () => {
    const fm = detectFrontMatter(makeState('---\na: 1\n...\n\n正文'))
    expect(fm?.body).toBe('a: 1')
  })

  it('光标在 front matter 外 → 块级 FrontMatterWidget 替换整块且无 HR/标题装饰', () => {
    const decos = collect(buildAll(makeState(DOC, DOC.length)))
    const w = decos.find((d) => d.kind === 'widget' && d.widget === 'FrontMatterWidget')
    expect(w).toBeDefined()
    expect(w!.block).toBe(true)
    expect(w!.from).toBe(0)
    expect(w!.to).toBe(FM_END)
    expect(decos.some((d) => d.kind === 'widget' && d.widget === 'HRWidget')).toBe(false)
    const inside = decos.filter(
      (d) => d.from < FM_END && !(d.kind === 'widget' && d.widget === 'FrontMatterWidget'),
    )
    expect(inside).toEqual([])
  })

  it('光标在 front matter 内 → 显示源码，无 FrontMatterWidget', () => {
    const cursor = DOC.indexOf('title')
    const decos = collect(buildAll(makeState(DOC, cursor)))
    expect(decos.some((d) => d.kind === 'widget' && d.widget === 'FrontMatterWidget')).toBe(false)
  })

  it('front matter 之后的行内与块级插件装饰不受影响，大纲不包含元数据行', () => {
    const doc = ['---', 'title: 示例文档', 'tags: [a, b]', '---', '', '# 正文标题', '', '段落 **粗体** 与 `代码`', '', '- 列表项', '', '结束'].join('\n')
    const state = makeState(doc, doc.length)
    const decos = collect(buildAll(state))
    expect(decos.some((d) => d.kind === 'line' && d.cls === 'md-h1')).toBe(true)
    expect(decos.some((d) => d.kind === 'mark' && d.cls === 'md-strong')).toBe(true)
    expect(decos.some((d) => d.kind === 'widget' && d.widget === 'BulletWidget')).toBe(true)
    const outline = getOutline(state)
    expect(outline.map((h) => h.text)).toEqual(['正文标题'])
  })

  it('正文中的分割线不受影响', () => {
    const doc = '---\na: 1\n---\n\n段落\n\n---\n\n结尾'
    const decos = collect(buildAll(makeState(doc, doc.length)))
    expect(decos.some((d) => d.kind === 'widget' && d.widget === 'FrontMatterWidget')).toBe(true)
    expect(decos.some((d) => d.kind === 'widget' && d.widget === 'HRWidget')).toBe(true)
  })
})
