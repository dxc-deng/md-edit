/**
 * 命令面板（Ctrl+K）：搜索并执行应用/编辑命令。
 * 纯过滤函数 filterCommands 独立导出，便于无 DOM 单元测试。
 */

export interface Command {
  id: string
  title: string
  category?: string
  shortcut?: string
  /** 额外搜索词（拼音、英文别名等） */
  keywords?: string
  run: () => void
}

/** 多词查询：每个词（不区分大小写）都需出现在标题/分类/关键词/快捷键中。 */
export function filterCommands(commands: readonly Command[], query: string): Command[] {
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (!tokens.length) return [...commands]
  return commands.filter((cmd) => {
    const hay = `${cmd.title} ${cmd.category ?? ''} ${cmd.keywords ?? ''} ${cmd.shortcut ?? ''}`.toLowerCase()
    return tokens.every((t) => hay.includes(t))
  })
}

export class CommandPalette {
  private backdrop: HTMLElement | null = null
  private input: HTMLInputElement | null = null
  private list: HTMLElement | null = null
  private results: Command[] = []
  private active = 0
  private prevActive: HTMLElement | null = null

  constructor(
    private readonly getCommands: () => Command[],
    private readonly options: {
      onClose?: () => void
      placeholder?: string
      emptyText?: string
      ariaLabel?: string
    } = {},
  ) {}

  get isOpen(): boolean {
    return this.backdrop !== null
  }

  toggle(): void {
    if (this.isOpen) this.close()
    else this.open()
  }

  open(): void {
    if (this.isOpen) return
    this.prevActive = (document.activeElement as HTMLElement | null) ?? null

    const backdrop = document.createElement('div')
    backdrop.className = 'md-backdrop md-palette-backdrop'

    const palette = document.createElement('div')
    palette.className = 'md-palette'
    palette.setAttribute('role', 'dialog')
    palette.setAttribute('aria-modal', 'true')
    palette.setAttribute('aria-label', this.options.ariaLabel ?? '命令面板')

    const input = document.createElement('input')
    input.className = 'md-palette-input'
    input.type = 'text'
    input.placeholder = this.options.placeholder ?? '输入命令名称或关键词…'
    input.id = 'md-palette-input'
    input.autocomplete = 'off'
    input.spellcheck = false
    input.setAttribute('role', 'combobox')
    input.setAttribute('aria-expanded', 'true')
    input.setAttribute('aria-controls', 'md-palette-list')
    input.setAttribute('aria-label', '搜索命令')

    const list = document.createElement('div')
    list.className = 'md-palette-list'
    list.id = 'md-palette-list'
    list.setAttribute('role', 'listbox')
    list.setAttribute('aria-label', '命令列表')

    const foot = document.createElement('div')
    foot.className = 'md-palette-foot'
    foot.innerHTML =
      '<span><kbd>↑</kbd><kbd>↓</kbd> 选择</span><span><kbd>Enter</kbd> 执行</span><span><kbd>Esc</kbd> 关闭</span>'

    palette.append(input, list, foot)
    backdrop.appendChild(palette)

    backdrop.addEventListener('mousedown', (e) => {
      if (e.target === backdrop) this.close()
    })
    backdrop.addEventListener('keydown', (e) => this.onKeydown(e))
    input.addEventListener('input', () => {
      this.active = 0
      this.render()
    })

    this.backdrop = backdrop
    this.input = input
    this.list = list
    this.results = []
    this.active = 0

    document.body.appendChild(backdrop)
    this.render()
    input.focus()
  }

  close(): void {
    if (!this.backdrop) return
    this.backdrop.remove()
    this.backdrop = null
    this.input = null
    this.list = null
    this.results = []
    if (this.options.onClose) {
      this.options.onClose()
    } else {
      const prev = this.prevActive
      if (prev && prev !== document.body && document.contains(prev)) prev.focus()
    }
    this.prevActive = null
  }

  private onKeydown(e: KeyboardEvent): void {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault()
      e.stopPropagation()
      this.close()
      return
    }
    switch (e.key) {
      case 'Escape':
        e.preventDefault()
        e.stopPropagation()
        this.close()
        return
      case 'ArrowDown':
        e.preventDefault()
        this.move(1)
        return
      case 'ArrowUp':
        e.preventDefault()
        this.move(-1)
        return
      case 'Enter':
        e.preventDefault()
        this.run(this.active)
        return
      case 'Tab':
        e.preventDefault()
        return
    }
  }

  private move(delta: number): void {
    const len = this.results.length
    if (!len) return
    this.active = (this.active + delta + len) % len
    this.syncActive()
  }

  private syncActive(): void {
    if (!this.list || !this.input) return
    const items = Array.from(this.list.children) as HTMLElement[]
    items.forEach((el, i) => {
      const on = i === this.active
      el.classList.toggle('active', on)
      el.setAttribute('aria-selected', on ? 'true' : 'false')
      if (on) {
        this.input!.setAttribute('aria-activedescendant', el.id)
        try {
          el.scrollIntoView({ block: 'nearest' })
        } catch {
          // 忽略无布局环境
        }
      }
    })
  }

  private render(): void {
    if (!this.list || !this.input) return
    const list = this.list
    this.results = filterCommands(this.getCommands(), this.input.value)
    if (this.active >= this.results.length) this.active = Math.max(0, this.results.length - 1)
    list.innerHTML = ''

    if (!this.results.length) {
      const empty = document.createElement('div')
      empty.className = 'md-palette-empty'
      empty.textContent = this.options.emptyText ?? '没有匹配的命令'
      list.appendChild(empty)
      this.input.removeAttribute('aria-activedescendant')
      return
    }

    this.results.forEach((cmd, i) => {
      const item = document.createElement('button')
      item.type = 'button'
      item.id = `md-palette-item-${i}`
      item.className = 'md-palette-item'
      item.setAttribute('role', 'option')
      item.setAttribute('aria-selected', 'false')

      const title = document.createElement('span')
      title.className = 't'
      title.textContent = cmd.title
      item.appendChild(title)

      if (cmd.category) {
        const cat = document.createElement('span')
        cat.className = 'c'
        cat.textContent = cmd.category
        item.appendChild(cat)
      }
      if (cmd.shortcut) {
        const sc = document.createElement('span')
        sc.className = 'sc'
        sc.textContent = cmd.shortcut
        item.appendChild(sc)
      }

      item.addEventListener('mousemove', () => {
        if (this.active !== i) {
          this.active = i
          this.syncActive()
        }
      })
      item.addEventListener('click', (e) => {
        e.preventDefault()
        this.run(i)
      })
      list.appendChild(item)
    })
    this.syncActive()
  }

  private run(index: number): void {
    const cmd = this.results[index]
    if (!cmd) return
    this.close()
    cmd.run()
  }
}
