import { describe, expect, it } from 'vitest'
import { linkAtPos } from '../src/editor-core/links'
import { makeState } from './helpers'

describe('linkAtPos（Ctrl+点击链接）', () => {
  it('行内链接文字内命中返回目标 URL', () => {
    const doc = '前文 [示例](https://example.com/a?b=1) 后文'
    const state = makeState(doc)
    expect(linkAtPos(state, doc.indexOf('示例') + 1)).toBe('https://example.com/a?b=1')
  })

  it('自动链接命中返回 URL', () => {
    const doc = '见 <https://example.org/x> 处'
    const state = makeState(doc)
    expect(linkAtPos(state, doc.indexOf('https://') + 3)).toBe('https://example.org/x')
  })

  it('普通文字与图片不返回链接', () => {
    const doc = '普通文字 ![alt](img.png) 结束'
    const state = makeState(doc)
    expect(linkAtPos(state, 2)).toBeNull()
    expect(linkAtPos(state, doc.indexOf('alt') + 1)).toBeNull()
  })

  it('未闭合/无链接语法返回 null', () => {
    const doc = '[not a link\nplain'
    const state = makeState(doc)
    expect(linkAtPos(state, 3)).toBeNull()
  })
})
