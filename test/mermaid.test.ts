import { describe, expect, it } from 'vitest'
import { buildAll, collect, makeState } from './helpers'
import { isMermaidInfo } from '../src/editor-core/decorate/mermaidWidget'

const DOC = ['开头', '', '```mermaid', 'graph TD', '  A --> B', '```', '', '结尾'].join('\n')
const FROM = DOC.indexOf('```mermaid')
const TO = DOC.indexOf('\n\n结尾')

describe('Mermaid 图表装饰', () => {
  it('isMermaidInfo 识别 mermaid 信息串', () => {
    expect(isMermaidInfo('mermaid')).toBe(true)
    expect(isMermaidInfo('Mermaid ')).toBe(true)
    expect(isMermaidInfo('mermaid title=foo')).toBe(true)
    expect(isMermaidInfo('js')).toBe(false)
    expect(isMermaidInfo('')).toBe(false)
  })

  it('光标在代码块外 → 整块被块级 MermaidWidget 替换', () => {
    const decos = collect(buildAll(makeState(DOC, DOC.length)))
    const w = decos.find((d) => d.kind === 'widget' && d.widget === 'MermaidWidget')
    expect(w).toBeDefined()
    expect(w!.block).toBe(true)
    expect(w!.from).toBe(FROM)
    expect(w!.to).toBe(TO)
  })

  it('光标在代码块内 → 显示源码，无 MermaidWidget', () => {
    const cursor = DOC.indexOf('A --> B')
    const decos = collect(buildAll(makeState(DOC, cursor)))
    expect(decos.some((d) => d.kind === 'widget' && d.widget === 'MermaidWidget')).toBe(false)
    expect(decos.some((d) => d.kind === 'line' && d.cls === 'md-code')).toBe(true)
  })

  it('普通代码块与空 mermaid 块不替换', () => {
    const js = '```js\nconst a = 1\n```\n\nx'
    expect(collect(buildAll(makeState(js, js.length))).some((d) => d.kind === 'widget')).toBe(false)
    const empty = '```mermaid\n```\n\nx'
    expect(collect(buildAll(makeState(empty, empty.length))).some((d) => d.widget === 'MermaidWidget')).toBe(false)
  })

  it('被图表替换的区域内不产生其他装饰（不重叠）', () => {
    const decos = collect(buildAll(makeState(DOC, DOC.length)))
    const inside = decos.filter(
      (d) => d.from >= FROM && d.from < TO && !(d.kind === 'widget' && d.widget === 'MermaidWidget'),
    )
    expect(inside).toEqual([])
  })
})
