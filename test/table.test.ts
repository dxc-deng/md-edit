import { describe, expect, it } from 'vitest'
import { parseTableSource, serializeTable, TableWidget } from '../src/editor-core/decorate/tableWidget'
import { buildAll, collect, makeState } from './helpers'

const TABLE = ['| 名称 | 数量 | 备注 |', '| :--- | ---: | :---: |', '| 苹果 | 3 | **甜** |', '| 梨 | 12 | `脆` |'].join('\n')

describe('parseTableSource', () => {
  it('解析表头、对齐与数据行', () => {
    const data = parseTableSource(TABLE)
    expect(data).not.toBeNull()
    expect(data!.headers).toEqual(['名称', '数量', '备注'])
    expect(data!.aligns).toEqual(['left', 'right', 'center'])
    expect(data!.rows).toEqual([
      ['苹果', '3', '**甜**'],
      ['梨', '12', '`脆`'],
    ])
  })

  it('无首尾竖线 / 无对齐标记', () => {
    const data = parseTableSource('a | b\n- | -\n1 | 2\n')
    expect(data).toEqual({ headers: ['a', 'b'], aligns: [null, null], rows: [['1', '2']] })
  })

  it('转义竖线与代码片段内的竖线不切分单元格', () => {
    const data = parseTableSource('| col |\n| --- |\n| a \\| b |\n| `x | y` |\n')
    expect(data!.rows).toEqual([['a | b'], ['`x | y`']])
  })

  it('缺列补空、多列截断，匹配表头列数', () => {
    const data = parseTableSource('| a | b |\n| - | - |\n| 1 |\n| 1 | 2 | 3 |\n')
    expect(data!.rows).toEqual([
      ['1', ''],
      ['1', '2'],
    ])
  })

  it('非法表格返回 null', () => {
    expect(parseTableSource('| a | b |')).toBeNull()
    expect(parseTableSource('| a | b |\n| --- |')).toBeNull()
    expect(parseTableSource('| a | b |\n| xxx | --- |')).toBeNull()
    expect(parseTableSource('')).toBeNull()
  })

  it('空单元格与仅表头表（无数据行）', () => {
    expect(parseTableSource('| a | b |\n| - | - |\n')).toMatchObject({ headers: ['a', 'b'], rows: [] })
    const data = parseTableSource('| a | b |\n| - | - |\n| | x |\n')
    expect(data!.rows).toEqual([['', 'x']])
  })
})

describe('serializeTable（网格序列化回写）', () => {
  it('解析 → 序列化 → 再解析保持等价，并对齐格式正确', () => {
    const data = parseTableSource(TABLE)!
    const out = serializeTable(data)
    expect(out).toBe(
      [
        '| 名称 | 数量 | 备注 |',
        '| :--- | ---: | :---: |',
        '| 苹果 | 3 | **甜** |',
        '| 梨 | 12 | `脆` |',
      ].join('\n'),
    )
    expect(parseTableSource(out)).toEqual(data)
  })

  it('单元格中的竖线会被转义且可无损解析', () => {
    const data = parseTableSource('| a | b |\n| --- | --- |\n| x | y |')!
    data.rows[0][0] = 'p|q'
    const out = serializeTable(data)
    expect(out).toContain('p\\|q')
    expect(parseTableSource(out)!.rows[0][0]).toBe('p|q')
  })

  it('新增列 / 行后序列化补全竖线', () => {
    const data = parseTableSource('| a |\n| --- |\n| 1 |')!
    data.headers.push('列 2')
    data.aligns.push('right')
    data.rows[0].push('2')
    data.rows.push(['3', '4'])
    expect(serializeTable(data)).toBe('| a | 列 2 |\n| --- | ---: |\n| 1 | 2 |\n| 3 | 4 |')
  })

  it('TableWidget.eq 仅在 from/source 相同时复用 DOM', () => {
    const d1 = parseTableSource(TABLE)!
    const a = new TableWidget(0, TABLE.length, TABLE, d1)
    const b = new TableWidget(0, TABLE.length, TABLE, parseTableSource(TABLE)!)
    const c = new TableWidget(0, TABLE.length, TABLE + '\n| x |', parseTableSource(TABLE + '\n| x | 1 | 2 |') ?? d1)
    expect(a.eq(b)).toBe(true)
    expect(a.eq(c)).toBe(false)
  })
})

describe('表格渲染装饰', () => {
  const doc = `段落\n\n${TABLE}\n\n结尾段落`
  const tableStart = doc.indexOf('| 名称')
  const tableEnd = doc.indexOf('\n\n结尾段落')
  const endPos = doc.length - 1

  it('光标在表格外 → 整表被块级 TableWidget 替换', () => {
    const decos = collect(buildAll(makeState(doc, endPos)))
    const widget = decos.find((d) => d.kind === 'widget' && d.widget === 'TableWidget')
    expect(widget).toBeDefined()
    expect(widget!.block).toBe(true)
    expect(widget!.from).toBe(tableStart)
    expect(widget!.to).toBe(tableEnd)
  })

  it('光标在表格内 → 显示源码（md-table 行样式），无 TableWidget', () => {
    const cursor = tableStart + 2
    const decos = collect(buildAll(makeState(doc, cursor)))
    expect(decos.some((d) => d.kind === 'widget' && d.widget === 'TableWidget')).toBe(false)
    expect(decos.filter((d) => d.kind === 'line' && d.cls === 'md-table')).toHaveLength(4)
  })

  it('被替换的表格区域内不产生任何行内装饰（不重叠）', () => {
    const decos = collect(buildAll(makeState(doc, endPos)))
    const inside = decos.filter(
      (d) => d.from >= tableStart && d.from < tableEnd && !(d.kind === 'widget' && d.widget === 'TableWidget'),
    )
    expect(inside).toEqual([])
  })

  it('表格单元格内公式不渲染为行内 Widget（光标在表格外）', () => {
    const mathDoc = '前文\n\n| 公式 |\n| --- |\n| $x^2$ |\n\n后文'
    const decos = collect(buildAll(makeState(mathDoc, mathDoc.length - 1)))
    expect(decos.some((d) => d.kind === 'widget' && d.widget === 'TableWidget')).toBe(true)
    expect(decos.some((d) => d.kind === 'widget' && d.widget === 'MathWidget')).toBe(false)
  })

  it('综合文档：TableWidget 与 HR / MathBlock 块替换互不重叠且合法排序', () => {
    const complex = ['| a | b |', '| - | - |', '| 1 | 2 |', '', '---', '', '$$', 'x^2', '$$', '', '| c |', '| - |', '| 3 |'].join('\n')
    // 光标停在 HR 与公式块之间的空行，不触碰任何被替换的块
    const cursor = complex.indexOf('---') + 4
    const decos = collect(buildAll(makeState(complex, cursor)))
    const blocks = decos.filter((d) => d.kind === 'widget' && d.block).sort((a, b) => a.from - b.from)
    expect(blocks.map((b) => b.widget)).toEqual(['TableWidget', 'HRWidget', 'MathBlockWidget', 'TableWidget'])
    for (let i = 1; i < blocks.length; i++) {
      expect(blocks[i].from).toBeGreaterThanOrEqual(blocks[i - 1].to)
    }
  })
})
