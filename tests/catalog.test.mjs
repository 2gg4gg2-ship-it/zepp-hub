// Каталог утилит: данные, страницы из app.json, иконки. Запуск: tests/run.sh
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { CATALOG, catalogIconPath } from './lib/catalog.js'
import { textWidth } from './lib/text.js'
import { TYPE } from './lib/theme.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const app = JSON.parse(readFileSync(join(ROOT, 'app.json'), 'utf8'))
const PAGES = app.targets.default.module.page.pages

test('id уникальны, у каждой строки есть название и описание', () => {
  const ids = CATALOG.map((c) => c.id)
  assert.equal(new Set(ids).size, ids.length)
  for (const c of CATALOG) {
    assert.ok(c.title && c.snip, c.id)
  }
})

test('готовые утилиты ведут на страницы, которые есть в app.json и на диске', () => {
  const ready = CATALOG.filter((c) => c.ready)
  assert.ok(ready.length >= 3)
  for (const c of ready) {
    assert.ok(c.page, c.id + ': нет страницы')
    assert.ok(PAGES.includes(c.page), c.id + ': страницы нет в app.json')
    assert.ok(existsSync(join(ROOT, c.page + '.js')), c.id + ': файла нет на диске')
  }
})

test('заглушек «Скоро» в каталоге нет: все пункты готовы и ведут на страницу', () => {
  for (const c of CATALOG) {
    assert.equal(c.ready, true, c.id + ': пункт не готов')
    assert.ok(c.page, c.id + ': нет страницы')
    assert.doesNotMatch(c.snip, /скоро|партия/i, c.id + ': остался текст-заглушка')
  }
})

test('названия и подписи помещаются в строку каталога (234 px) без обрезки', () => {
  for (const c of CATALOG) {
    assert.ok(textWidth(c.title, TYPE.body) <= 234, c.id + ': название шире строки: ' + c.title)
    assert.ok(textWidth(c.snip, TYPE.caption) <= 234, c.id + ': подпись шире строки: ' + c.snip)
  }
})

test('иконка каждой строки есть в assets/icons/ (белый PNG 28 px)', () => {
  for (const c of CATALOG) {
    assert.ok(existsSync(join(ROOT, 'assets', 'icons', c.icon + '-w28.png')), c.icon)
    assert.equal(catalogIconPath(c.icon), 'icons/' + c.icon + '-w28.png')
  }
})

test('в app.json все страницы Модуля 4 зарегистрированы', () => {
  for (const p of ['page/catalog', 'page/dictaphone', 'page/remote', 'page/digest', 'page/shazam', 'page/quest', 'page/games']) {
    assert.ok(PAGES.includes(p), p)
  }
})
