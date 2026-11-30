import { describe, expect, it } from 'vitest'
import { wrapTransactionSpec, isWrappedBy, isInsideLink } from '../src/editor-core/keymap'
import { makeState } from './helpers'
import { EditorSelection } from '@codemirror/state'
import type { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'

/** 应用 wrap 事务并返回新状态 */
function applyWrap(state: EditorState, marker: string): EditorState {
  return state.update(wrapTransactionSpec(state, marker)).state
}

/** 构造一个仅用于「查询」的伪 view（isWrappedBy/isInsideLink 只读 state） */
const fakeView = (state: EditorState) => ({ state }) as unknown as EditorView

describe('wrapTransactionSpec（三态智能包裹）', () => {
  it('普通选区 → 包裹', () => {
    const s = makeState('hello world', 6, 11)
    const after = applyWrap(s, '**')
    expect(after.doc.toString()).toBe('hello **world**')
    expect(after.selection.main.from).toBe(8)
    expect(after.selection.main.to).toBe(13)
  })

  it('选区紧贴两侧标记（渲染态选中内层文字）→ 取消包裹', () => {
    const s = makeState('a **b** c', 4, 5)
    const after = applyWrap(s, '**')
    expect(after.doc.toString()).toBe('a b c')
    expect(after.selection.main.from).toBe(2)
    expect(after.selection.main.to).toBe(3)
  })

  it('选区自带完整标记 → 剥离', () => {
    const s = makeState('a **b** c', 2, 7)
    const after = applyWrap(s, '**')
    expect(after.doc.toString()).toBe('a b c')
    expect(after.selection.main.from).toBe(2)
    expect(after.selection.main.to).toBe(3)
  })

  it('空选区 → 插入成对标记并把光标停在中间', () => {
    const s = makeState('x', 1)
    const after = applyWrap(s, '*')
    expect(after.doc.toString()).toBe('x**')
    expect(after.selection.main.head).toBe(2)
  })

  it('强调标记 == 同样适用（与工具条共用）', () => {
    const s = makeState('亮', 0, 1)
    expect(applyWrap(s, '==').doc.toString()).toBe('==亮==')
    const wrapped = makeState('a ==亮== b', 4, 5)
    expect(applyWrap(wrapped, '==').doc.toString()).toBe('a 亮 b')
  })

  it('多光标各自独立处理', () => {
    const s = makeState('aa bb')
    const s2 = s.update({
      selection: EditorSelection.create([
        EditorSelection.range(0, 2),
        EditorSelection.range(3, 5),
      ]),
    }).state
    const after = applyWrap(s2, '*')
    expect(after.doc.toString()).toBe('*aa* *bb*')
  })
})

describe('isWrappedBy / isInsideLink（工具条选中态判定）', () => {
  it('选区处于标记内侧 → true', () => {
    const s = makeState('a **b** c', 4, 5)
    expect(isWrappedBy(fakeView(s), '**')).toBe(true)
  })

  it('选区不在标记内 → false', () => {
    const s = makeState('a **b** c', 0, 1)
    expect(isWrappedBy(fakeView(s), '**')).toBe(false)
  })

  it('空选区 → false（不显示选中态）', () => {
    const s = makeState('a **b** c', 4)
    expect(isWrappedBy(fakeView(s), '**')).toBe(false)
  })

  it('链接内侧判定', () => {
    const inside = makeState('[文字](https://x.y)', 1, 3)
    expect(isInsideLink(fakeView(inside))).toBe(true)
    const outside = makeState('[文字](https://x.y)', 0, 1)
    expect(isInsideLink(fakeView(outside))).toBe(false)
  })
})
