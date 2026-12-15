import { describe, expect, it } from 'vitest'
import { buildTableTemplate, detectSlashQuery, filterSlashItems } from '../src/editor-core/menu/slashMenu'
import { makeState } from './helpers'

describe('detectSlashQuery（/ 命令触发规则）', () => {
  it('行首输入 / → 触发', () => {
    expect(detectSlashQuery(makeState('/', 1))).toEqual({ from: 0, to: 1, query: '' })
  })

  it('中文字符后输入 /（用户主场景）→ 触发', () => {
    const s = makeState('一段文字/', 5)
    expect(detectSlashQuery(s)).toEqual({ from: 4, to: 5, query: '' })
  })

  it('CJK 后带查询词 → 触发并提取小写 query 与替换范围', () => {
    const s = makeState('文字/Biao', 7)
    expect(detectSlashQuery(s)).toEqual({ from: 2, to: 7, query: 'biao' })
  })

  it('空白后 / → 触发', () => {
    const s = makeState('hello /', 7)
    expect(detectSlashQuery(s)?.from).toBe(6)
  })

  it('全角 ／ 也触发', () => {
    const s = makeState('文字／', 3)
    expect(detectSlashQuery(s)).toEqual({ from: 2, to: 3, query: '' })
  })

  it('URL / 路径（紧跟拉丁字母、冒号、斜杠）→ 不触发', () => {
    expect(detectSlashQuery(makeState('https://', 8))).toBeNull()
    expect(detectSlashQuery(makeState('a/b', 3))).toBeNull()
  })

  it('代码围栏内 / → 不触发', () => {
    const s = makeState('```\n/\n```', 5)
    expect(detectSlashQuery(s)).toBeNull()
  })

  it('非空选区 → 不触发', () => {
    const s = makeState('一段文字/', 2, 4)
    expect(detectSlashQuery(s)).toBeNull()
  })

  it('查询词超过 24 字符 → 不触发（防止误吞长行）', () => {
    const s = makeState('/' + 'a'.repeat(25), 26)
    expect(detectSlashQuery(s)).toBeNull()
  })
})

describe('filterSlashItems（命令过滤）', () => {
  it('空查询返回全部 11 条命令', () => {
    expect(filterSlashItems('')).toHaveLength(11)
  })

  it('拼音缩写 biao → 三个标题项', () => {
    expect(filterSlashItems('biao').map((i) => i.name)).toEqual(['一级标题', '二级标题', '三级标题'])
  })

  it('中文「表格」精确命中', () => {
    const names = filterSlashItems('表格').map((i) => i.name)
    expect(names).toContain('表格')
  })

  it('拼音 gs → 公式块', () => {
    expect(filterSlashItems('gs').map((i) => i.name)).toContain('公式块')
  })

  it('无匹配 → 空数组', () => {
    expect(filterSlashItems('zzzz')).toEqual([])
  })

  it('表格项标记 picker，选中后打开行列选择器', () => {
    const table = filterSlashItems('表格').find((i) => i.name === '表格')
    expect(table?.picker).toBe(true)
  })
})

describe('buildTableTemplate（表格尺寸选择器）', () => {
  it('3 行 3 列：表头 + 分隔行 + 2 行数据', () => {
    expect(buildTableTemplate(3, 3)).toBe(
      ['| 列 1 | 列 2 | 列 3 |', '| --- | --- | --- |', '|  |  |  |', '|  |  |  |'].join('\n'),
    )
  })

  it('1 列 2 行', () => {
    expect(buildTableTemplate(2, 1)).toBe(['| 列 1 |', '| --- |', '|  |'].join('\n'))
  })

  it('1 行（仅表头）与数值钳制', () => {
    expect(buildTableTemplate(1, 2)).toBe(['| 列 1 | 列 2 |', '| --- | --- |'].join('\n'))
    expect(buildTableTemplate(0, 0)).toBe(['| 列 1 |', '| --- |'].join('\n'))
  })
})
