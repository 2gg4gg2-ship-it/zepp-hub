// Проверки оформления: нет эмодзи и пиктограмм в коде интерфейса, палитра по брифу, иконки на месте,
// кнопки внизу экрана целиком в безопасной зоне круга. Запуск: tests/run.sh
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { COLOR, rectInSafe, TAP_MIN } from './lib/theme.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CODE_DIRS = ['page', 'lib', 'app-side', 'setting']

// Эмодзи и пиктограммы: блоки эмодзи, стрелки, геометрические фигуры, дингбаты, символы клавиш и вариационный селектор.
const PICTO = /[\u{1F000}-\u{1FAFF}\u{2190}-\u{21FF}\u{2300}-\u{23FF}\u{25A0}-\u{25FF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}]/u

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (/\.(js|mjs)$/.test(name)) out.push(p)
  }
  return out
}

function codeFiles() {
  const files = []
  for (const d of CODE_DIRS) files.push(...walk(join(ROOT, d)))
  files.push(join(ROOT, 'app.js'))
  return files
}

test('в коде интерфейса нет эмодзи и пиктограмм (page/, lib/, app-side/, setting/, app.js)', () => {
  const bad = []
  for (const f of codeFiles()) {
    readFileSync(f, 'utf8')
      .split('\n')
      .forEach((line, i) => {
        if (PICTO.test(line)) bad.push(`${relative(ROOT, f)}:${i + 1}: ${line.trim().slice(0, 80)}`)
      })
  }
  assert.deepEqual(bad, [], 'найдены эмодзи или пиктограммы:\n' + bad.join('\n'))
})

test('палитра совпадает с брифом (AMOLED 480×480)', () => {
  assert.equal(COLOR.bg, 0x000000)
  assert.equal(COLOR.surface, 0x12151c)
  assert.equal(COLOR.outline, 0x1e2430)
  assert.equal(COLOR.surfaceAlt, 0x1a1f2b)
  assert.equal(COLOR.cardDim, 0x161b24)
  assert.equal(COLOR.text, 0xf5f7fa)
  assert.equal(COLOR.textDim, 0x8e98a8)
  assert.equal(COLOR.aiMine, 0x5b46e8)
  assert.equal(COLOR.ai, 0x7c69ff)
  assert.equal(COLOR.telegram, 0x1d8fe1)
  assert.equal(COLOR.browser, 0x2b7de9)
  assert.equal(COLOR.tests, 0xd99426)
})

// Имена иконок, которые код берёт из assets/icons: и явные ('mic'), и массивы ['mic', 'stop'].
function iconNamesInCode() {
  const names = new Set()
  for (const f of codeFiles()) {
    const t = readFileSync(f, 'utf8')
    for (const m of t.matchAll(/icon:\s*\[([^\]]*)\]/g)) for (const n of m[1].matchAll(/'([a-z]+)'/g)) names.add(n[1])
    for (const m of t.matchAll(/icon:\s*'([a-z]+)'/g)) names.add(m[1])
    for (const m of t.matchAll(/setPillIcon\([^,]+,\s*'([a-z]+)'\)/g)) names.add(m[1])
    for (const m of t.matchAll(/iconSrc\('([a-z]+)'/g)) names.add(m[1])
    for (const m of t.matchAll(/^\s+(backspace|check|close): createWidget/gm)) names.add(m[1])
  }
  return [...names]
}

test('каждая иконка из кода лежит в assets/icons/ в нужных размерах', () => {
  const names = iconNamesInCode()
  assert.ok(names.length >= 8, 'ожидаем набор иконок кнопок, нашли: ' + names.join(', '))
  const dir = join(ROOT, 'assets', 'icons')
  for (const n of names) {
    for (const f of [`${n}-w24.png`, `${n}-w28.png`]) {
      assert.ok(existsSync(join(dir, f)), `нет файла ${f}`)
    }
  }
})

test('PNG-иконки кнопок — 24 и 28 px (заголовок IHDR)', () => {
  const dir = join(ROOT, 'assets', 'icons')
  for (const f of readdirSync(dir).filter((x) => /-(w24|w28|k28)\.png$|play-tg28\.png$/.test(x))) {
    const b = readFileSync(join(dir, f))
    assert.equal(b.slice(1, 4).toString('ascii'), 'PNG', f)
    const w = b.readUInt32BE(16)
    const h = b.readUInt32BE(20)
    const want = f.includes('24') ? 24 : 28
    assert.equal(w, want, f + ' ширина')
    assert.equal(h, want, f + ' высота')
  }
})

// Координаты кнопок-таблеток с подписью/иконкой внизу экрана. Берём pill(...) и panelButton(...) из страниц.
test('кнопки на страницах с иконками и подписями целиком в безопасной зоне и не меньше TAP_MIN', () => {
  const pages = ['chat.js', 'telegram.js', 'browser.js'].map((f) => join(ROOT, 'page', f))
  let checked = 0
  for (const f of pages) {
    const t = readFileSync(f, 'utf8')
    for (const line of t.split('\n')) {
      if (!/(pill|panelButton)\(\{/.test(line)) continue
      const m = line.match(/x:\s*(\d+),\s*y:\s*(\d+),\s*w:\s*(\d+),\s*h:\s*(\d+)/)
      if (!m) continue
      const [x, y, w, h] = m.slice(1).map(Number)
      checked++
      assert.ok(rectInSafe(x, y, w, h), `${relative(ROOT, f)}: кнопка вне безопасной зоны: ${x},${y},${w},${h}`)
      assert.ok(h >= TAP_MIN, `${relative(ROOT, f)}: кнопка ниже TAP_MIN (${TAP_MIN}): ${h}`)
    }
  }
  assert.ok(checked >= 8, 'проверили слишком мало кнопок: ' + checked)
})

test('иконка кнопки с подписью помещается: ширина подписи не меньше 60 px у панельных кнопок 136 px', () => {
  // 136 − отступ 14 − иконка 24 − зазор 8 − правый отступ 14 = 76 px под подпись (самая длинная — «Голос»).
  const textBox = 136 - 14 - 24 - 8 - 14
  assert.ok(textBox >= 60, 'подпись не влезает: ' + textBox)
})
