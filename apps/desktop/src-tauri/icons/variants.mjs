// 四个图标设计方向，各渲染 512px 预览图到 icons/preview/。
// A 朱砂#（现版） / B 墨色#+朱砂点 / C 纸白M↓ / D 纸白底墨色#+朱砂下划线
import { deflateSync } from 'node:zlib'
import { writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const outDir = join(here, 'preview')
mkdirSync(outDir, { recursive: true })

const ACCENT = [176, 61, 46]
const ACCENT_BRIGHT = [193, 70, 46]
const PAPER = [250, 249, 246]
const INK = [34, 33, 30]
const MUTED = [138, 133, 120]

function crc32(buf) {
  let table = crc32.table
  if (!table) {
    table = crc32.table = new Int32Array(256)
    for (let n = 0; n < 256; n++) {
      let c = n
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
      table[n] = c
    }
  }
  let crc = -1
  for (let i = 0; i < buf.length; i++) crc = (crc >>> 8) ^ table[(crc ^ buf[i]) & 0xff]
  return (crc ^ -1) >>> 0
}
function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([len, body, crc])
}
function encodePng(px, size) {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  const stride = size * 4 + 1
  const raw = Buffer.alloc(size * stride)
  for (let y = 0; y < size; y++) {
    raw[y * stride] = 0
    Buffer.from(px.buffer, y * size * 4, size * 4).copy(raw, y * stride + 1)
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

// ---- 图形引擎（1024 基准坐标） ----
function makeCanvas() {
  const size = 1024
  return {
    size,
    px: new Uint8ClampedArray(size * size * 4),
    set(x, y, c, a = 255) {
      if (x < 0 || y < 0 || x >= size || y >= size) return
      const i = (y * size + x) * 4
      this.px[i] = c[0]
      this.px[i + 1] = c[1]
      this.px[i + 2] = c[2]
      this.px[i + 3] = a
    },
    roundedRect(x0, y0, x1, y1, radius, c) {
      for (let y = Math.max(0, y0); y < Math.min(this.size, y1); y++) {
        for (let x = Math.max(0, x0); x < Math.min(this.size, x1); x++) {
          const dx = x < x0 + radius ? x0 + radius - x : x > x1 - radius ? x - (x1 - radius) : 0
          const dy = y < y0 + radius ? y0 + radius - y : y > y1 - radius ? y - (y1 - radius) : 0
          if (dx * dx + dy * dy <= radius * radius) this.set(x, y, c)
        }
      }
    },
    eachPixel(cb) {
      for (let y = 0; y < this.size; y++)
        for (let x = 0; x < this.size; x++) {
          const c = cb(x, y)
          if (c) this.set(x, y, c)
        }
    },
  }
}

function distSeg(px, py, x0, y0, x1, y1) {
  const dx = x1 - x0
  const dy = y1 - y0
  const t = Math.max(0, Math.min(1, ((px - x0) * dx + (py - y0) * dy) / (dx * dx + dy * dy)))
  return Math.hypot(px - (x0 + t * dx), py - (y0 + t * dy))
}

/** 斜切 # 字符（半宽 hw，剪切量 shear） */
function drawHash(cv, c, box, hw, shear) {
  const { x0, x1, y0, y1, h1, h2 } = box
  cv.eachPixel((x, y) => {
    if (y >= y0 && y < y1 && x >= x0 && x < x1) {
      const t = (y - y0) / (y1 - y0)
      for (const base of [x0 + 58, x1 - 58 - hw * 2]) {
        const bx = base + shear * t
        if (x >= bx && x < bx + hw) return c
      }
    }
    if ((y >= h1 && y < h1 + hw) || (y >= h2 && y < h2 + hw)) {
      if (x >= x0 && x < x1) return c
    }
    return null
  })
}

function pointInTriangle(px, py, [ax, ay], [bx, by], [cx2, cy2]) {
  const s1 = (bx - ax) * (py - ay) - (by - ay) * (px - ax)
  const s2 = (cx2 - bx) * (py - by) - (cy2 - by) * (px - bx)
  const s3 = (ax - cx2) * (py - cy2) - (ay - cy2) * (px - cx2)
  const neg = s1 < 0 || s2 < 0 || s3 < 0
  const pos = s1 > 0 || s2 > 0 || s3 > 0
  return !(neg && pos)
}

const R = 230

// ---- A：朱砂底 + 纸白斜切 #（现版基准） ----
function variantA() {
  const cv = makeCanvas()
  cv.roundedRect(0, 0, 1024, 1024, R, ACCENT)
  drawHash(cv, PAPER, { x0: 242, x1: 782, y0: 242, y1: 782, h1: 372, h2: 568 }, 84, 70)
  return cv
}

// ---- B：墨色底 + 纸白斜切 # + 朱砂圆点 ----
function variantB() {
  const cv = makeCanvas()
  cv.roundedRect(0, 0, 1024, 1024, R, INK)
  drawHash(cv, PAPER, { x0: 242, x1: 782, y0: 242, y1: 782, h1: 372, h2: 568 }, 84, 70)
  cv.eachPixel((x, y) => {
    const d = Math.hypot(x - 800, y - 800)
    return d <= 56 ? ACCENT_BRIGHT : null
  })
  return cv
}

// ---- C：朱砂底 + 纸白 M↓（Markdown 协会符号） ----
function variantC() {
  const cv = makeCanvas()
  cv.roundedRect(0, 0, 1024, 1024, R, ACCENT_BRIGHT)
  const hw = 44
  cv.eachPixel((x, y) => {
    // M（左侧）：三段粗线
    const m =
      distSeg(x, y, 150, 784, 150, 260) <= hw ||
      distSeg(x, y, 150, 260, 380, 560) <= hw ||
      distSeg(x, y, 380, 560, 610, 260) <= hw ||
      distSeg(x, y, 610, 260, 610, 784) <= hw
    if (m) return PAPER
    // ↓（右侧）：竖线 + 三角头
    if (x >= 730 && x < 818 && y >= 300 && y < 560) return PAPER
    if (pointInTriangle(x, y, [660, 560], [888, 560], [774, 724])) return PAPER
    return null
  })
  return cv
}

// ---- D：纸白底 + 墨色斜切 # + 朱砂下划线 ----
function variantD() {
  const cv = makeCanvas()
  cv.roundedRect(0, 0, 1024, 1024, R, PAPER)
  drawHash(cv, INK, { x0: 242, x1: 782, y0: 212, y1: 700, h1: 330, h2: 500 }, 84, 70)
  cv.eachPixel((x, y) => {
    // 朱砂短下划线（# 右下）
    if (x >= 560 && x < 792 && y >= 736 && y < 788) return ACCENT_BRIGHT
    return null
  })
  return cv
}

const variants = { A: variantA(), B: variantB(), C: variantC(), D: variantD() }

// 用法：node variants.mjs                 → 渲染 4 张 512 预览图
//       node variants.mjs <方案> <尺寸> <输出路径>  → 渲染指定方案与尺寸
const [argK, argSize, argOut] = process.argv.slice(2)
if (argK) {
  const fns = { A: variantA, B: variantB, C: variantC, D: variantD }
  const cv = fns[argK]()
  const px = cv.px
  // 非 1024 尺寸：从 1024 画布等比采样
  const size = Number(argSize) || 1024
  const k = size / cv.size
  const scaled = new Uint8ClampedArray(size * size * 4)
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const sx = Math.min(cv.size - 1, Math.round(x / k))
      const sy = Math.min(cv.size - 1, Math.round(y / k))
      const si = (sy * cv.size + sx) * 4
      const di = (y * size + x) * 4
      scaled[di] = cv.px[si]
      scaled[di + 1] = cv.px[si + 1]
      scaled[di + 2] = cv.px[si + 2]
      scaled[di + 3] = cv.px[si + 3]
    }
  const png = encodePng(scaled, size)
  writeFileSync(argOut, png)
  console.log(`${argK}@${size} → ${argOut} (${png.length} bytes)`)
} else {
  for (const [k, cv] of Object.entries(variants)) {
    const p = join(outDir, `variant-${k}.png`)
    const png = encodePng(cv.px, cv.size)
    writeFileSync(p, png)
    console.log(`${k} → ${p}`)
  }
  console.log('done')
}
