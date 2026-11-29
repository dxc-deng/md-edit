/** Initial document shown on first launch — doubles as a feature tour. */
export const WELCOME_DOC = `# 欢迎使用 md-edit

一个 **所见即所得** 的 Markdown 编辑器：源码是唯一数据源，渲染只是“装饰”。

试试把光标移到下面的文字上，观察语法符号的显隐：

这是一段文本，包含 **粗体**、*斜体*、~~删除线~~、\`行内代码\`，还有一个 [链接](https://markdown.com.cn)。

## 任务列表

- [x] 支持光标处显示语法、移开后渲染
- [x] 中文输入法友好
- [ ] 点击复选框试试

## 引用

> 简洁是终极的复杂。
> —— 达·芬奇

## 代码块

\`\`\`javascript
// 语法高亮由嵌套语言驱动
function hello(name) {
  console.log(\`你好，\${name}！\`)
}
hello('世界')
\`\`\`

## 表格

| 语法 | 示例 | 效果 |
| --- | --- | --- |
| 粗体 | \`**文字**\` | 粗体 |
| 斜体 | \`*文字*\` | 斜体 |

## 公式

行内公式 \`$E = mc^2$\` 看起来像这样：$E = mc^2$

$$
\\int_{-\\infty}^{\\infty} e^{-x^2} \\, dx = \\sqrt{\\pi}
$$

## 图片

![Logo](data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20width='72'%20height='72'%3E%3Crect%20width='72'%20height='72'%20rx='14'%20fill='%234a89dc'/%3E%3Ctext%20x='36'%20y='46'%20font-size='30'%20text-anchor='middle'%20fill='white'%20font-family='sans-serif'%3EM%3C/text%3E%3C/svg%3E)

---

更多：顶部按钮可打开/保存本地 \`.md\` 文件、切换源码模式（Ctrl+/）、切换主题、导出 HTML/PDF。快捷键 **Ctrl+B** 加粗、**Ctrl+I** 斜体、Tab 缩进列表。
`
