/**
 * 用户设置（外观 / 编辑器偏好）与设置面板、快捷键速查面板。
 * 所有设置落在 localStorage，主题沿用 `md-editor:theme` 兼容旧值。
 */

export const THEME_KEY = 'md-editor:theme'
export const SETTINGS_KEY = 'md-editor:settings'

export interface EditorSettings {
  /** 编辑器字号（px） */
  fontSize: number
  /** 正文最大宽度（px） */
  contentWidth: number
  /** 自动保存已打开的文件 */
  autosave: boolean
}

export const DEFAULT_SETTINGS: EditorSettings = { fontSize: 16, contentWidth: 720, autosave: true }

const FONT_MIN = 14
const FONT_MAX = 20
const WIDTH_MIN = 600
const WIDTH_MAX = 960

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(n)))
}

export function getSettings(): EditorSettings {
  try {
    const raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? 'null') as Partial<EditorSettings> | null
    const fontSize = Number(raw?.fontSize)
    const contentWidth = Number(raw?.contentWidth)
    return {
      fontSize: clamp(Number.isFinite(fontSize) && fontSize ? fontSize : DEFAULT_SETTINGS.fontSize, FONT_MIN, FONT_MAX),
      contentWidth: clamp(
        Number.isFinite(contentWidth) && contentWidth ? contentWidth : DEFAULT_SETTINGS.contentWidth,
        WIDTH_MIN,
        WIDTH_MAX,
      ),
      autosave: raw?.autosave !== false,
    }
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

export function updateSettings(patch: Partial<EditorSettings>): EditorSettings {
  const next = { ...getSettings(), ...patch }
  next.fontSize = clamp(next.fontSize, FONT_MIN, FONT_MAX)
  next.contentWidth = clamp(next.contentWidth, WIDTH_MIN, WIDTH_MAX)
  next.autosave = !!next.autosave
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(next))
  } catch {
    // 隐私模式等：仅本次生效
  }
  applySettings(next)
  return next
}

/** 把设置同步到 CSS 变量（主题令牌由 html.theme-dark 控制）。 */
export function applySettings(s: EditorSettings = getSettings()): void {
  const root = document.documentElement
  root.style.setProperty('--md-editor-font-size', `${s.fontSize}px`)
  root.style.setProperty('--md-content-width', `${s.contentWidth}px`)
}

// ---------- 主题 ----------

export function isDark(): boolean {
  return localStorage.getItem(THEME_KEY) === 'dark'
}

export function applyTheme(): void {
  // 主题类挂在 <html> 上：body 需要 :root 作用域里的令牌。
  document.documentElement.classList.toggle('theme-dark', isDark())
  try {
    document.dispatchEvent(new CustomEvent('md-theme-change'))
  } catch {
    // ignore
  }
}

export function setDark(dark: boolean): void {
  try {
    localStorage.setItem(THEME_KEY, dark ? 'dark' : 'light')
  } catch {
    // ignore
  }
  applyTheme()
}

export function toggleTheme(): void {
  setDark(!isDark())
}

// ---------- 快捷键速查数据 ----------

export interface ShortcutItem {
  keys: string
  desc: string
}

export interface ShortcutGroup {
  title: string
  items: ShortcutItem[]
}

export const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: '文件',
    items: [
      { keys: 'Ctrl+O', desc: '打开文件' },
      { keys: 'Ctrl+P', desc: '快速打开最近文件' },
      { keys: 'Ctrl+S', desc: '保存' },
      { keys: 'Ctrl+Shift+S', desc: '另存为' },
      { keys: 'Ctrl+Alt+N', desc: '新建文件' },
      { keys: 'Ctrl+T', desc: '新建标签页' },
      { keys: 'Ctrl+W', desc: '关闭当前标签页' },
      { keys: 'Ctrl+Tab / Ctrl+Shift+Tab', desc: '切换标签页' },
    ],
  },
  {
    title: '编辑',
    items: [
      { keys: 'Ctrl+K', desc: '打开命令面板' },
      { keys: 'Ctrl+B', desc: '加粗选中文本' },
      { keys: 'Ctrl+I', desc: '斜体选中文本' },
      { keys: 'Ctrl+F', desc: '查找 / 替换' },
      { keys: 'Ctrl+Z', desc: '撤销' },
      { keys: 'Ctrl+Shift+Z / Ctrl+Y', desc: '重做' },
      { keys: 'Tab / Shift+Tab', desc: '列表项缩进 / 反缩进' },
      { keys: 'Enter', desc: '列表、引用自动续行' },
      { keys: '/', desc: '行首或中文 / 标点后呼出插入菜单' },
      { keys: 'Ctrl+点击', desc: '打开链接（系统默认浏览器）' },
    ],
  },
  {
    title: '视图与导出',
    items: [
      { keys: 'Ctrl+/', desc: '切换源码模式' },
      { keys: 'Ctrl+E', desc: '打开导出菜单（HTML / PDF）' },
      { keys: 'Ctrl+,', desc: '打开设置' },
      { keys: 'Ctrl+Shift+/', desc: '打开快捷键速查' },
    ],
  },
  {
    title: '其他',
    items: [{ keys: 'Esc', desc: '关闭菜单 / 面板' }],
  },
]

// ---------- 弹层管理 ----------

type PanelKind = 'settings' | 'shortcuts'

export interface PanelOptions {
  onClose?: () => void
}

let openBackdrop: HTMLElement | null = null
let openKind: PanelKind | null = null
let restoreFocus: (() => void) | null = null

export function isPanelOpen(): boolean {
  return openBackdrop !== null
}

export function closePanel(): void {
  if (!openBackdrop) return
  openBackdrop.remove()
  openBackdrop = null
  openKind = null
  const cb = restoreFocus
  restoreFocus = null
  cb?.()
}

function trapFocus(container: HTMLElement, e: KeyboardEvent): void {
  if (e.key !== 'Tab') return
  const focusable = Array.from(
    container.querySelectorAll<HTMLElement>('button, select, input, [href], [tabindex]:not([tabindex="-1"])'),
  ).filter((el) => !(el as HTMLButtonElement).disabled && el.offsetParent !== null)
  if (!focusable.length) return
  const first = focusable[0]
  const last = focusable[focusable.length - 1]
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault()
    last.focus()
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault()
    first.focus()
  }
}

function mountPanel(kind: PanelKind, modal: HTMLElement, options: PanelOptions): void {
  closePanel()
  const prevActive = document.activeElement as HTMLElement | null
  const backdrop = document.createElement('div')
  backdrop.className = 'md-backdrop'
  backdrop.appendChild(modal)

  const closeBtn = modal.querySelector<HTMLButtonElement>('.md-modal-close')
  backdrop.addEventListener('mousedown', (e) => {
    if (e.target === backdrop) closePanel()
  })
  closeBtn?.addEventListener('click', () => closePanel())
  backdrop.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      closePanel()
      return
    }
    trapFocus(modal, e)
  })

  document.body.appendChild(backdrop)
  openBackdrop = backdrop
  openKind = kind
  restoreFocus = () => {
    if (options.onClose) options.onClose()
    else if (prevActive && prevActive !== document.body && document.contains(prevActive)) prevActive.focus()
  }
  closeBtn?.focus()
}

function buildModal(title: string): HTMLElement {
  const modal = document.createElement('div')
  modal.className = 'md-modal'
  modal.setAttribute('role', 'dialog')
  modal.setAttribute('aria-modal', 'true')
  modal.setAttribute('aria-label', title)
  modal.innerHTML = `
    <header class="md-modal-head">
      <h2></h2>
      <button type="button" class="md-modal-close" aria-label="关闭">✕</button>
    </header>
    <div class="md-modal-body"></div>
  `
  modal.querySelector('h2')!.textContent = title
  return modal
}

// ---------- 设置面板 ----------

export function openSettingsPanel(options: PanelOptions = {}): void {
  if (openKind === 'settings') {
    closePanel()
    return
  }
  const modal = buildModal('设置')
  const body = modal.querySelector('.md-modal-body')!
  body.innerHTML = `
    <div class="md-section-title">外观</div>
    <label class="md-setting-row">
      <span class="label">主题<span class="hint">浅色纸感 / 深色墨纸</span></span>
      <span class="md-setting-control">
        <select data-setting="theme" aria-label="主题">
          <option value="light">浅色</option>
          <option value="dark">深色</option>
        </select>
      </span>
    </label>
    <label class="md-setting-row">
      <span class="label">编辑器字号<span class="hint">正文与标题按比例缩放</span></span>
      <span class="md-setting-control">
        <input type="range" data-setting="fontSize" min="${FONT_MIN}" max="${FONT_MAX}" step="1" aria-label="编辑器字号" />
        <span class="md-setting-value" data-value="fontSize"></span>
      </span>
    </label>
    <label class="md-setting-row">
      <span class="label">内容区宽度<span class="hint">正文列的最大宽度</span></span>
      <span class="md-setting-control">
        <input type="range" data-setting="contentWidth" min="${WIDTH_MIN}" max="${WIDTH_MAX}" step="20" aria-label="内容区宽度" />
        <span class="md-setting-value" data-value="contentWidth"></span>
      </span>
    </label>
    <div class="md-section-title">编辑器</div>
    <label class="md-setting-row">
      <span class="label">自动保存<span class="hint">编辑已打开的文件后自动写回磁盘</span></span>
      <span class="md-setting-control">
        <input type="checkbox" data-setting="autosave" aria-label="自动保存" />
      </span>
    </label>
  `

  const themeSel = body.querySelector<HTMLSelectElement>('[data-setting="theme"]')!
  const fontInput = body.querySelector<HTMLInputElement>('[data-setting="fontSize"]')!
  const fontValue = body.querySelector<HTMLElement>('[data-value="fontSize"]')!
  const widthInput = body.querySelector<HTMLInputElement>('[data-setting="contentWidth"]')!
  const widthValue = body.querySelector<HTMLElement>('[data-value="contentWidth"]')!
  const autoInput = body.querySelector<HTMLInputElement>('[data-setting="autosave"]')!

  const sync = (): void => {
    const s = getSettings()
    themeSel.value = isDark() ? 'dark' : 'light'
    fontInput.value = String(s.fontSize)
    fontValue.textContent = `${s.fontSize}px`
    widthInput.value = String(s.contentWidth)
    widthValue.textContent = `${s.contentWidth}px`
    autoInput.checked = s.autosave
  }
  sync()

  themeSel.addEventListener('change', () => {
    setDark(themeSel.value === 'dark')
    sync()
  })
  fontInput.addEventListener('input', () => {
    updateSettings({ fontSize: Number(fontInput.value) })
    sync()
  })
  widthInput.addEventListener('input', () => {
    updateSettings({ contentWidth: Number(widthInput.value) })
    sync()
  })
  autoInput.addEventListener('change', () => {
    updateSettings({ autosave: autoInput.checked })
    sync()
  })

  mountPanel('settings', modal, options)
}

// ---------- 快捷键速查面板 ----------

export function openShortcutsPanel(options: PanelOptions = {}): void {
  if (openKind === 'shortcuts') {
    closePanel()
    return
  }
  const modal = buildModal('快捷键速查')
  const body = modal.querySelector('.md-modal-body')!
  for (const group of SHORTCUT_GROUPS) {
    const section = document.createElement('section')
    section.className = 'md-shortcut-group'
    const title = document.createElement('div')
    title.className = 'md-section-title'
    title.textContent = group.title
    section.appendChild(title)

    for (const item of group.items) {
      const row = document.createElement('div')
      row.className = 'md-shortcut-row'
      const desc = document.createElement('span')
      desc.className = 'desc'
      desc.textContent = item.desc
      const keys = document.createElement('span')
      keys.className = 'md-shortcut-keys'
      for (const part of item.keys.split(' / ')) {
        const kbd = document.createElement('kbd')
        kbd.textContent = part
        keys.appendChild(kbd)
      }
      row.append(desc, keys)
      section.appendChild(row)
    }
    body.appendChild(section)
  }
  mountPanel('shortcuts', modal, options)
}
