import { describe, expect, it } from 'vitest'
import { getOutline } from '../src/editor-core/outline'
import { makeState } from './helpers'

describe('getOutline（大纲提取）', () => {
  it('ATX 标题层级与文本', () => {
    const s = makeState('# 一级\n\n正文\n\n## 二级\n\n### 三级\n')
    expect(getOutline(s)).toEqual([
      { level: 1, text: '一级', from: 0 },
      { level: 2, text: '二级', from: expect.any(Number) },
      { level: 3, text: '三级', from: expect.any(Number) },
    ])
  })

  it('Setext 标题（=== / ---）', () => {
    const s = makeState('Setext 一\n===\n\nSetext 二\n---\n')
    const outline = getOutline(s)
    expect(outline.map((h) => [h.level, h.text])).toEqual([
      [1, 'Setext 一'],
      [2, 'Setext 二'],
    ])
  })

  it('跳过代码块里的 #（语法树守卫）', () => {
    const s = makeState('# 真标题\n\n```\n# 代码里的井号\n```\n')
    expect(getOutline(s).map((h) => h.text)).toEqual(['真标题'])
  })

  it('标题内含行内样式时保留原文文本', () => {
    const s = makeState('## 带 **粗体** 的标题\n')
    expect(getOutline(s)[0].text).toBe('带 **粗体** 的标题')
  })
})
