import { describe, expect, it } from 'vitest'
import type { EditorState, TransactionSpec } from '@codemirror/state'
import { makeState } from './helpers'
import {
  insertBlockSpec,
  TABLE_CURSOR,
  TABLE_SNIPPET,
  toggleHeadingSpec,
  toggleLinePrefixSpec,
  wrapFenceSpec,
} from '../src/format'
import { filterCommands, type Command } from '../src/commandPalette'

function run(
  doc: string,
  pos: number,
  fn: (state: EditorState) => TransactionSpec,
  end?: number,
): { doc: string; head: number; anchor: number; selected: string } {
  const state = makeState(doc, pos, end)
  const next = state.update(fn(state)).state
  const sel = next.selection.main
  return {
    doc: next.doc.toString(),
    head: sel.head,
    anchor: sel.anchor,
    selected: next.sliceDoc(sel.from, sel.to),
  }
}

describe('标题命令', () => {
  it('普通行加一级标题并移动光标', () => {
    const r = run('hello', 5, (s) => toggleHeadingSpec(s, 1))
    expect(r.doc).toBe('# hello')
    expect(r.head).toBe(7)
  })

  it('同级再执行一次取消标题', () => {
    const r = run('# hello', 7, (s) => toggleHeadingSpec(s, 1))
    expect(r.doc).toBe('hello')
    expect(r.head).toBe(5)
  })

  it('不同级别直接换前缀', () => {
    const r = run('## hello', 3, (s) => toggleHeadingSpec(s, 1))
    expect(r.doc).toBe('# hello')
    expect(r.head).toBe(2)
  })

  it('光标在行首时落到新前缀之后', () => {
    const r = run('hello', 0, (s) => toggleHeadingSpec(s, 3))
    expect(r.doc).toBe('### hello')
    expect(r.head).toBe(4)
  })
})

describe('行前缀命令', () => {
  it('无序列表添加与取消（保留缩进）', () => {
    expect(run('item', 0, (s) => toggleLinePrefixSpec(s, 'bullet')).doc).toBe('- item')
    const off = run('  - item', 8, (s) => toggleLinePrefixSpec(s, 'bullet'))
    expect(off.doc).toBe('  item')
    expect(off.head).toBe(6)
  })

  it('无序 → 任务列表切换', () => {
    const r = run('  - item', 6, (s) => toggleLinePrefixSpec(s, 'task'))
    expect(r.doc).toBe('  - [ ] item')
  })

  it('任务列表再执行取消', () => {
    const r = run('- [ ] todo', 6, (s) => toggleLinePrefixSpec(s, 'task'))
    expect(r.doc).toBe('todo')
  })

  it('多行有序列表按行编号', () => {
    const r = run('a\nb\nc', 0, (s) => toggleLinePrefixSpec(s, 'ordered'), 5)
    expect(r.doc).toBe('1. a\n2. b\n3. c')
    expect(r.selected).toBe('1. a\n2. b\n3. c')
  })

  it('多行有序列表全带前缀时整体移除', () => {
    const r = run('1. a\n2. b', 0, (s) => toggleLinePrefixSpec(s, 'ordered'), 9)
    expect(r.doc).toBe('a\nb')
    expect(r.selected).toBe('a\nb')
  })

  it('混合选择统一补前缀', () => {
    const r = run('- a\nb', 0, (s) => toggleLinePrefixSpec(s, 'bullet'), 5)
    expect(r.doc).toBe('- a\n- b')
    expect(r.selected).toBe('- a\n- b')
  })

  it('引用添加与取消', () => {
    expect(run('quote', 0, (s) => toggleLinePrefixSpec(s, 'quote')).doc).toBe('> quote')
    expect(run('> quote', 2, (s) => toggleLinePrefixSpec(s, 'quote')).doc).toBe('quote')
  })

  it('标题行转列表会移除标题前缀', () => {
    expect(run('# title', 3, (s) => toggleLinePrefixSpec(s, 'bullet')).doc).toBe('- title')
  })

  it('空文档为无操作', () => {
    expect(run('', 0, (s) => toggleLinePrefixSpec(s, 'bullet')).doc).toBe('')
  })
})

describe('块级插入', () => {
  it('空文档插入表格模板并把光标放到第一格', () => {
    const r = run('', 0, (s) => insertBlockSpec(s, TABLE_SNIPPET, TABLE_CURSOR))
    expect(r.doc).toBe(TABLE_SNIPPET + '\n')
    expect(r.head).toBe(TABLE_CURSOR)
  })

  it('非空行前插入块并补前后空行（文档开头）', () => {
    const r = run('hello', 5, (s) => insertBlockSpec(s, '---'))
    expect(r.doc).toBe('---\n\nhello')
  })

  it('段落中间的空行位置替换为空行后接块', () => {
    const r = run('a\n\nb', 2, (s) => insertBlockSpec(s, '---'))
    expect(r.doc).toBe('a\n---\n\nb')
  })

  it('段落之间的文本行前插入块并保证空行分隔', () => {
    const r = run('a\nb', 2, (s) => insertBlockSpec(s, '---'))
    expect(r.doc).toBe('a\n\n---\n\nb')
  })
})

describe('围栏块命令', () => {
  it('空行插入代码围栏并把光标放到中间行', () => {
    const r = run('a\n\nb', 2, (s) => wrapFenceSpec(s, '```'))
    expect(r.doc).toBe('a\n```\n\n```\n\nb')
    expect(r.head).toBe(6)
  })

  it('空行插入公式块', () => {
    const r = run('', 0, (s) => wrapFenceSpec(s, '$$'))
    expect(r.doc).toBe('$$\n\n$$\n')
    expect(r.head).toBe(3)
  })

  it('选区按行包裹并保持选中内容', () => {
    const r = run('one\ntwo\nthree', 4, (s) => wrapFenceSpec(s, '```'), 7)
    expect(r.doc).toBe('one\n```\ntwo\n```\nthree')
    expect(r.selected).toBe('two')
  })

  it('光标在非空文本行时把该行包成围栏块', () => {
    const r = run('hello', 2, (s) => wrapFenceSpec(s, '$$'))
    expect(r.doc).toBe('$$\nhello\n$$')
    expect(r.head).toBe(5)
  })
})

describe('filterCommands', () => {
  const cmds: Command[] = [
    { id: 'a', title: '加粗', category: '格式', keywords: 'bold strong', shortcut: 'Ctrl+B', run() {} },
    { id: 'b', title: '切换源码模式', category: '视图', keywords: 'source', shortcut: 'Ctrl+/', run() {} },
    { id: 'c', title: '打开设置', category: '视图', keywords: 'settings preferences', run() {} },
  ]

  it('空查询返回全部命令', () => {
    expect(filterCommands(cmds, '').map((c) => c.id)).toEqual(['a', 'b', 'c'])
    expect(filterCommands(cmds, '   ').map((c) => c.id)).toEqual(['a', 'b', 'c'])
  })

  it('按标题 / 英文关键词 / 快捷键（不区分大小写）匹配', () => {
    expect(filterCommands(cmds, '源码').map((c) => c.id)).toEqual(['b'])
    expect(filterCommands(cmds, 'SOURCE').map((c) => c.id)).toEqual(['b'])
    expect(filterCommands(cmds, 'ctrl+b').map((c) => c.id)).toEqual(['a'])
    expect(filterCommands(cmds, 'CTRL+/').map((c) => c.id)).toEqual(['b'])
  })

  it('多词查询需要全部命中', () => {
    expect(filterCommands(cmds, '格式 bold').map((c) => c.id)).toEqual(['a'])
    expect(filterCommands(cmds, '视图 设置').map((c) => c.id)).toEqual(['c'])
    expect(filterCommands(cmds, '视图 bold')).toEqual([])
  })

  it('无匹配返回空数组', () => {
    expect(filterCommands(cmds, 'zzzzz')).toEqual([])
  })
})
