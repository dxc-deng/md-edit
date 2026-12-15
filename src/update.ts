/**
 * 更新检查：对比 GitHub Releases 最新版本与当前应用版本。
 * 纯比较函数与检查函数分离，便于无网络单元测试。
 */

export interface UpdateInfo {
  latest: string
  url: string
  hasUpdate: boolean
  notes?: string
}

/** 语义化版本比较（仅比较 main.minor.patch 数字段，忽略前缀 v 与预发布后缀）。 */
export function compareVersions(a: string, b: string): number {
  const parse = (v: string): number[] =>
    v
      .trim()
      .replace(/^v/i, '')
      .split(/[.+-]/)
      .slice(0, 3)
      .map((p) => parseInt(p, 10) || 0)
  const pa = parse(a)
  const pb = parse(b)
  for (let i = 0; i < 3; i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (diff !== 0) return diff > 0 ? 1 : -1
  }
  return 0
}

export function isNewerVersion(latest: string, current: string): boolean {
  return compareVersions(latest, current) > 0
}

const LATEST_RELEASE_URL = 'https://api.github.com/repos/dxc-deng/md-edit/releases/latest'

export async function checkForUpdates(
  current: string,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = 8000,
): Promise<UpdateInfo> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetchImpl(LATEST_RELEASE_URL, {
      headers: { Accept: 'application/vnd.github+json' },
      signal: controller.signal,
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const data = (await res.json()) as { tag_name?: string; html_url?: string; body?: string }
    const latest = String(data.tag_name ?? '').replace(/^v/i, '')
    if (!latest) throw new Error('无法解析版本号')
    return {
      latest,
      url: data.html_url ?? 'https://github.com/dxc-deng/md-edit/releases/latest',
      hasUpdate: isNewerVersion(latest, current),
      notes: data.body,
    }
  } finally {
    clearTimeout(timer)
  }
}
