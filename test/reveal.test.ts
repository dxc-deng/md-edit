import { describe, expect, it } from 'vitest'
import { EditorSelection } from '@codemirror/state'
import { selectionTouches } from '../src/editor-core/decorate/reveal'

const sel = (ranges: Array<[number, number?]>) =>
  EditorSelection.create(ranges.map(([a, h]) => EditorSelection.range(a, h ?? a)))

describe('selectionTouches（光标显隐规则）', () => {
  it('空光标在节点区间外 → 不接触', () => {
    expect(selectionTouches(sel([[0]]), 5, 10)).toBe(false)
  })

  it('空光标在节点区间内 → 接触', () => {
    expect(selectionTouches(sel([[7]]), 5, 10)).toBe(true)
  })

  it('端点包含：光标恰在节点起点/终点 → 接触（reveal 边界语义）', () => {
    expect(selectionTouches(sel([[5]]), 5, 10)).toBe(true)
    expect(selectionTouches(sel([[10]]), 5, 10)).toBe(true)
  })

  it('选中文本与节点部分重叠 → 接触', () => {
    expect(selectionTouches(sel([[1, 6]]), 5, 10)).toBe(true)
    expect(selectionTouches(sel([[9, 20]]), 5, 10)).toBe(true)
  })

  it('多光标：任一光标接触即接触', () => {
    expect(selectionTouches(sel([[0], [20], [8]]), 5, 10)).toBe(true)
    expect(selectionTouches(sel([[0], [20]]), 5, 10)).toBe(false)
  })
})
