import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = join(new URL('.', import.meta.url).pathname, '..')
const DIR = join(ROOT, 'assets', 'default.r', 'icons')
const REQUIRED = ['mic', 'stop', 'keyboard', 'play', 'close', 'back', 'pencil', 'check', 'backspace', 'sparkle', 'globe', 'plane', 'gear']

test('папка иконок на месте, все файлы PNG', () => {
  assert.ok(existsSync(DIR), 'нет папки ' + DIR)
  const files = readdirSync(DIR).filter((f) => f.endsWith('.png'))
  assert.ok(files.length >= 20, 'мало иконок: ' + files.length)
  for (const f of files) {
    const b = readFileSync(join(DIR, f))
    assert.ok(b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47, 'не PNG: ' + f)
  }
})

test('каждая базовая иконка есть хотя бы в одном размере', () => {
  const files = readdirSync(DIR)
  for (const n of REQUIRED) assert.ok(files.some((f) => f.startsWith(n + '-') || f === n + '.png'), 'нет иконки: ' + n)
})

test('все литеральные ссылки icons/*.png из страниц и библиотек указывают на существующие файлы', () => {
  const names = new Set()
  for (const dir of ['page', 'lib']) {
    for (const f of readdirSync(join(ROOT, dir))) {
      if (!f.endsWith('.js')) continue
      const t = readFileSync(join(ROOT, dir, f), 'utf8')
      for (const m of t.matchAll(/icons\/([a-z0-9-]+)\.png/g)) names.add(m[1] + '.png')
    }
  }
  // Литеральные пути не обязательны: страницы берут иконки через iconSrc (имя + размер).
  for (const f of names) assert.ok(existsSync(join(DIR, f)), 'нет файла: ' + f)
})
