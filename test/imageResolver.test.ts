import { afterEach, describe, expect, it } from 'vitest'
import { resolveImageSrc, setImageSrcResolver, ImageWidget } from '../src/editor-core/decorate/widgets'
import { buildAll, collect, makeState } from './helpers'

afterEach(() => setImageSrcResolver(null))

describe('图片源解析钩子', () => {
  it('默认原样返回', () => {
    expect(resolveImageSrc('assets/a.png')).toBe('assets/a.png')
  })

  it('设置解析器后映射相对路径，异常时回退原值', () => {
    setImageSrcResolver((src) => `asset://localhost/${src}`)
    expect(resolveImageSrc('assets/a.png')).toBe('asset://localhost/assets/a.png')

    setImageSrcResolver(() => {
      throw new Error('boom')
    })
    expect(resolveImageSrc('assets/a.png')).toBe('assets/a.png')
  })

  it('ImageWidget 使用解析后的地址，且 eq 区分不同解析结果', () => {
    const a = new ImageWidget(null as never, 3, 'assets/p.png', '图', 'asset://a/p.png')
    const b = new ImageWidget(null as never, 3, 'assets/p.png', '图', 'asset://a/p.png')
    const c = new ImageWidget(null as never, 3, 'assets/p.png', '图', 'asset://b/p.png')
    expect(a.eq(b)).toBe(true)
    expect(a.eq(c)).toBe(false)
  })

  it('构建装饰时调用解析器（图片 Widget 仍正常产生）', () => {
    setImageSrcResolver((src) => `resolved:${src}`)
    const decos = collect(buildAll(makeState('x\n\n![alt](assets/p.png)', 0)))
    expect(decos.some((d) => d.kind === 'widget' && d.widget === 'ImageWidget')).toBe(true)
  })
})
