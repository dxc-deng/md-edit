# md-edit

一个 Typora 风格的**所见即所得** Markdown 桌面编辑器（Tauri + CodeMirror 6）。

- 源码即真相：markdown 原文始终是唯一数据源，渲染只是「装饰」——保存 100% 无损
- Typora 手感：光标所在处显示 `**语法**`，移开即渲染为富文本样式
- 基于 CodeMirror 6 + lezer-markdown 增量语法树，中文输入法（IME）友好
- KaTeX 公式（行内 `$…$` 与块级 `$$…$$`）、GFM 任务列表、表格、代码高亮
- 大纲侧栏、明暗主题、源码模式（Ctrl+/）、查找替换（Ctrl+F）
- **`/` 命令菜单**：在行首、空白、中文字符或标点之后输入 `/`（或全角 `／`）呼出，插入一级~三级标题/列表/引用/代码块/表格/公式块等，支持中文与拼音缩写过滤、方向键选择；URL 场景（`http://`）不触发。提示：中文输入法下 `/` 通常变成「、」，需切换英文模式输入半角 `/`
- **选区浮动工具条**：选中文本后在选区上方出现——加粗 / 斜体 / 删除线 / **强调（`==高亮==`，自定义解析器）** / 行内代码 / 链接；按钮随选区状态呈按下态，再次点击取消
- **选区浮动工具条**：选中文本后在选区上方出现——加粗 / 斜体 / 删除线 / 行内代码 / 链接
- **图片粘贴/拖入本地化**：粘贴或拖入图片自动插入引用（浏览器支持时写入文档同目录 `assets/`，否则 base64 内嵌）
- **最近文件**：文件句柄持久化（IndexedDB），「打开」下拉直达
- **大纲跟随滚动**：滚动正文时侧栏自动标记当前章节
- **导出渲染公式**：导出 HTML/PDF 时 KaTeX 渲染 `$…$` 与 `$$…$$`
- 打开 / 保存本地 `.md` 文件（File System Access API + 降级方案）、自动保存
- 导出 HTML / 打印导出 PDF

## 下载安装

最新 Windows 安装包（NSIS / MSI）见 **[Releases](https://github.com/dxc-deng/md-edit/releases/latest)**。安装包未签名，SmartScreen 提示时选择「更多信息 → 仍要运行」。

## 快速开始

```bash
npm install
npm run tauri dev      # 启动桌面应用（开发模式，前端热更新）
npm run tauri build    # 生产构建 + 安装包（NSIS / MSI）
npm run check          # TypeScript 类型检查
npm test               # 单元测试（vitest：装饰系统 / 命令菜单 / 高亮解析 / 大纲）
```

打开 `demo/all-syntax.md` 可一览全部支持的语法。

## 快捷键

| 按键 | 功能 |
| --- | --- |
| Ctrl+B / Ctrl+I | 加粗 / 斜体（选中即包裹，再按取消） |
| Enter | 列表、引用自动续行；空项退出 |
| Tab / Shift+Tab | 列表项缩进 / 反缩进 |
| Ctrl+F | 查找替换 |
| Ctrl+S / Ctrl+Shift+S | 保存 / 另存为 |
| Ctrl+O | 打开文件 |
| Ctrl+E | 导出菜单（HTML / PDF） |
| Ctrl+/ | 源码模式切换 |

## 架构

采用 **Tauri 官方模板结构**（前端与 `src-tauri` 同级）：

```
src/                   # 前端源码
│   ├── main.ts        #   应用装配（文件读写、大纲、导出、主题）
│   └── editor-core/   #   编辑器核心（CodeMirror 6 混合渲染，框架无关、可独立复用）
src-tauri/             # Tauri 2 桌面外壳（Rust 工程）
test/                  # 单元测试（vitest，headless）
demo/                  # 全语法演示文档
```

产品形态**仅桌面端**。开发统一用 `npm run tauri dev`（Vite 热更新直达桌面窗口，devUrl 固定 1420 端口）。Windows 需 Rust + MSVC C++ 工具链 + WebView2（Win10/11 一般自带）。文件读写走 File System Access API（WebView2 支持），后续可切换 Tauri fs 插件获得原生对话框。

**渲染原理**（`src/editor-core/decorate/`）：

1. markdown 源文本存于 CodeMirror `EditorState`，永远不被改写
2. `@lezer/markdown` 增量解析出语法树
3. **行内装饰**（ViewPlugin，视口范围）：隐藏 `**`、`~~`、反引号、链接括号并给正文加样式；图片 / 行内公式 / 任务复选框以 Widget 呈现
4. **块级替换装饰**（StateField，全文档）：CodeMirror 规定 block 级替换只能由 StateField 提供——水平分割线、Setext 下划线、块级公式在此渲染
5. **光标显隐规则**（`decorate/reveal.ts`）：选区与语法节点区间相交（含端点）即显示原文语法，否则隐藏——这是 Typora 手感的核心
6. **IME 保护**：输入法组合输入期间冻结装饰重建，避免打断中文输入
7. **坐标映射约束**：`.cm-line` 行元素上禁止垂直 margin/padding（CodeMirror 不把它们计入高度映射，会导致点击落点错位）；块级间距一律用行高或 Widget 内部 padding 实现

## 已知边界（roadmap）

- 表格：源码态样式化显示（Obsidian 早期同款），交互式表格网格编辑在计划中
- 大文档（~1MB）单次按键装饰重建约 20ms；后续可引入按视口分块的 StateField
- 主 bundle 未做代码分割（language-data 打包了全部嵌套语言高亮）
- 后续：Mermaid 图表、命令面板（Ctrl+K）、多文件标签页、桌面版 Tauri fs 原生文件对话框
- 开发提示：编辑器核心位于 `src/editor-core/`（vite root 内），改动与前端一样即时热更新，无需重启 dev server

## License

MIT
