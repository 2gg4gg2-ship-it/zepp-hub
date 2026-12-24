import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sanitizeMode, sanitizeRole, roleTitle, searchTitle, providerRows, pageWindow, sourceLabel, fmtSecs, pagesFor, waitLabel, ROLES, SEARCH_OPTIONS } from './lib/ask.js'
import { LAYOUT, bodyLines, allRects } from './lib/askview.js'
import { rectInSafe } from './lib/theme.js'
import { fitLines } from './lib/text.js'

test('режимы и роли: неизвестное значение нейтрально', () => {
  assert.equal(sanitizeMode('long'), 'long')
  assert.equal(sanitizeMode('что-то'), 'short')
  assert.equal(sanitizeRole('translate'), 'translate')
  assert.equal(sanitizeRole('злой-роль'), '')
  assert.equal(roleTitle('study'), 'Учёба')
  assert.equal(ROLES.length, 4)
  assert.equal(SEARCH_OPTIONS[0].id, 'none')
  assert.equal(searchTitle('external'), 'Внешний поиск')
})

test('провайдеры из профиля: первый пункт «Авто», окно из четырёх строк с прокруткой', () => {
  const rows = providerRows([{ id: 'nv', name: 'Nvidia' }, { id: 'or', name: 'OrcaRouter' }, { id: 'th', name: 'Token Harbor' }, { id: 'bz', name: 'BazaarLink' }, { id: 'x' }])
  assert.equal(rows[0].id, '')
  assert.equal(rows[0].title, 'Авто (Kairema)')
  assert.equal(rows.length, 6)
  const w = pageWindow(rows, 0)
  assert.equal(w.items.length, 4)
  assert.equal(pageWindow(rows, 99).offset, 2)
  assert.equal(pageWindow([], 0).items.length, 0)
  assert.deepEqual(providerRows(undefined), [{ id: '', title: 'Авто (Kairema)' }])
})

test('подписи источника и времени', () => {
  assert.equal(sourceLabel('kairema', 1.8), 'Kairema · 1.8 с')
  assert.equal(sourceLabel('worker', 2.4), 'Резерв · 2.4 с')
  assert.equal(fmtSecs(0.04), '0.0 с')
  assert.equal(waitLabel('kairema'), 'Kairema · Nvidia отвечает')
  assert.equal(waitLabel('worker'), 'Резерв отвечает')
})

test('страницы ответа: весь текст на месте, без многоточия', () => {
  const text = 'Слово '.repeat(200) + 'конец ответа'
  const pages = pagesFor(text, { width: LAYOUT.answer.body.w, size: 22, lines: bodyLines() })
  const flat = pages.flat().join(' ')
  assert.equal(flat, fitLines(text, LAYOUT.answer.body.w, 22).join(' '))
  assert.ok(!flat.includes('…'))
  assert.ok(flat.endsWith('конец ответа'))
  pages.forEach((p) => assert.ok(p.length <= bodyLines()))
  assert.ok(pages.length > 1)
  assert.deepEqual(pagesFor('', { width: 300, size: 22, lines: 5 }), [['']])
})

test('все прямоугольники экранов внутри безопасной зоны R ≤ 216', () => {
  const rects = allRects()
  assert.ok(rects.length > 40, 'прямоугольников мало: ' + rects.length)
  for (const r of rects) assert.ok(rectInSafe(r.x, r.y, r.w, r.h), 'вне безопасной зоны: ' + r.name + ' ' + JSON.stringify(r))
})

test('кнопки экранов ассистента не ниже TAP_MIN (56 px)', () => {
  const pills = [LAYOUT.start.voice, LAYOUT.start.keyboard, LAYOUT.start.write, LAYOUT.answer.retry, LAYOUT.answer.prev, LAYOUT.answer.mic, LAYOUT.answer.keyboard, LAYOUT.answer.next, LAYOUT.record.stop, LAYOUT.process.stop, LAYOUT.empty.retry, LAYOUT.quick.back, ...LAYOUT.quick.rows]
  for (const p of pills) assert.ok(p.h >= 56, 'кнопка ниже 56: ' + JSON.stringify(p))
})

test('кнопки ответа не перекрываются по горизонтали', () => {
  const row = [LAYOUT.answer.prev, LAYOUT.answer.mic, LAYOUT.answer.keyboard, LAYOUT.answer.next]
  for (let i = 1; i < row.length; i++) assert.ok(row[i].x >= row[i - 1].x + row[i - 1].w, 'перекрытие в ряду ' + i)
})

test('текст ответа внутри безопасной зоны', () => {
  const b = LAYOUT.answer.body
  assert.ok(rectInSafe(b.x, b.y, b.w, b.h))
})
