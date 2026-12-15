import { describe, expect, it } from 'vitest'
import { checkForUpdates, compareVersions, isNewerVersion } from '../src/update'

describe('版本比较与更新检查', () => {
  it('compareVersions 比较主/次/修订号', () => {
    expect(compareVersions('0.4.0', '0.3.0')).toBe(1)
    expect(compareVersions('0.3.0', '0.4.0')).toBe(-1)
    expect(compareVersions('v0.4.0', '0.4.0')).toBe(0)
    expect(compareVersions('0.10.0', '0.9.9')).toBe(1)
    expect(compareVersions('1.0.0', '0.99.99')).toBe(1)
    expect(compareVersions('0.4.0-beta.1', '0.4.0')).toBe(0)
  })

  it('isNewerVersion', () => {
    expect(isNewerVersion('v0.4.0', '0.3.0')).toBe(true)
    expect(isNewerVersion('0.3.0', '0.3.0')).toBe(false)
    expect(isNewerVersion('0.2.9', '0.3.0')).toBe(false)
  })

  it('checkForUpdates 解析 GitHub Releases 响应', async () => {
    const fakeFetch = (async () =>
      new Response(JSON.stringify({ tag_name: 'v0.5.0', html_url: 'https://example.com/rel', body: 'notes' }), {
        status: 200,
      })) as unknown as typeof fetch
    const info = await checkForUpdates('0.4.0', fakeFetch)
    expect(info).toEqual({
      latest: '0.5.0',
      url: 'https://example.com/rel',
      hasUpdate: true,
      notes: 'notes',
    })
  })

  it('checkForUpdates 处理 HTTP 错误', async () => {
    const fakeFetch = (async () => new Response('rate limited', { status: 403 })) as unknown as typeof fetch
    await expect(checkForUpdates('0.4.0', fakeFetch)).rejects.toThrow('HTTP 403')
  })
})
