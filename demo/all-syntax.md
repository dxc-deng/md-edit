---
title: 全语法演示
tags: [markdown, demo]
---

# 全语法演示

这份文件覆盖了编辑器支持的所有语法，用于走查渲染效果。

## 行内样式

这是普通段落，含 **粗体**、*斜体*、***粗斜体***、~~删除线~~、`行内代码`，以及 [链接](https://example.com "带标题的链接")。

再试一下嵌套：**粗体中带 *斜体* 的部分**，以及 `代码中的 **星号**`。

自动链接：<https://example.com>

## 标题层级

### 三级标题

#### 四级标题

##### 五级标题

###### 六级标题

Setext 风格标题
===

Setext 二级
---

## 列表

- 无序列表项一
- 无序列表项二
  - 嵌套项二之一
  - 嵌套项二之二
    - 三级嵌套
- 无序列表项三

1. 有序列表一
2. 有序列表二
   1. 嵌套有序项
3. 有序列表三

- [ ] 待办任务
- [x] 已完成任务
- [ ] 带嵌套的任务
  - [x] 子任务完成

## 引用

> 这是一段引用文字。
> 引用可以连续多行。
>
> > 嵌套引用
>
> 引用中的列表：
> - 第一项
> - 第二项

## 代码块

```javascript
const greeting = '你好';
function greet(name) {
  if (!name) return greeting;
  return `${greeting}，${name}！`;
}
console.log(greet('世界'));
```

```python
def fib(n):
    a, b = 0, 1
    while a < n:
        print(a, end=' ')
        a, b = b, a + b

fib(100)
```

无语言代码块：

```
plain text block
```

缩进代码块：

    const indented = true;

## 表格

| 左对齐 | 居中 | 右对齐 |
| :--- | :---: | ---: |
| a | b | c |
| 更长一点的单元格 | **粗体单元格** | $x^2$ |

> 点击表格任意单元格可原地编辑（Tab / Shift+Tab 切换单元格，Enter / Shift+Enter 上下移动，Tab 到末尾自动加行），表格下方工具条可增删行列或切回源码。

## 分割线

---

***

## 数学公式

行内公式：质能方程 $E = mc^2$ 以及 $\alpha + \beta = \gamma$。

块级公式：

$$
\frac{n!}{k!(n-k)!} = \binom{n}{k}
$$

单行块公式：$$\sum_{i=1}^{n} i = \frac{n(n+1)}{2}$$

## Mermaid 图表

```mermaid
graph TD
  A[开始] --> B{判断}
  B -->|是| C[完成]
  B -->|否| D[重试]
```

## 图片

![占位图](data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20width='120'%20height='80'%3E%3Crect%20width='120'%20height='80'%20rx='8'%20fill='%23e8eef7'/%3E%3Ctext%20x='60'%20y='46'%20font-size='14'%20text-anchor='middle'%20fill='%234a89dc'%20font-family='sans-serif'%3EIMAGE%3C/text%3E%3C/svg%3E)

加载失败的图片会显示回退样式：

![失效图片](https://.invalid/nonexistent.png)

## 边界情况

转义符号：\*\*不是粗体\*\*、\\ 不是转义。

未闭合语法应原样显示：**未闭合粗体、$未闭合公式

硬换行：  
上一行末尾有两个空格。
