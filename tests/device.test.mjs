// Пульт iQOO: подписи заряда, буфер, лимит текста. Запуск: tests/run.sh
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { batteryLabel, clipboardLines, clipboardCard, clipOut, CLIP_MAX, CARD_W } from './lib/device.js'
import { textWidth } from './lib/text.js'
import { TYPE } from './lib/theme.js'

test('заряд: целое, в пределах 0..100, пометка зарядки', () => {
  assert.equal(batteryLabel({ percent: 87.4, status: 'DISCHARGING', plugged: false }), 'Заряд iQOO: 87%')
  assert.equal(batteryLabel({ percent: 140, status: 'CHARGING', plugged: true }), 'Заряд iQOO: 100%, заряжается')
  assert.equal(batteryLabel({ percent: -5 }), 'Заряд iQOO: 0%')
})

test('заряд: мусор даёт честную подпись, а не NaN', () => {
  assert.equal(batteryLabel(null), 'Заряд: нет данных')
  assert.equal(batteryLabel({ percent: 'много' }), 'Заряд: нет данных')
  assert.equal(batteryLabel({ percent: NaN }), 'Заряд: нет данных')
})

test('буфер: пустой текст — понятная подпись', () => {
  assert.deepEqual(clipboardLines(''), ['Буфер пуст'])
  assert.deepEqual(clipboardLines('   '), ['Буфер пуст'])
})

test('буфер: не больше трёх строк, длинный текст режется многоточием', () => {
  const lines = clipboardLines('слово '.repeat(200), 268)
  assert.ok(lines.length <= 3)
  assert.ok(lines[lines.length - 1].endsWith('…'))
})

test('текст для буфера телефона: обрезка пробелов и лимит моста', () => {
  assert.equal(clipOut('  пароль123 \n'), 'пароль123')
  assert.equal(clipOut('x'.repeat(CLIP_MAX + 50)).length, CLIP_MAX)
  assert.equal(clipOut('   '), '')
  assert.equal(clipOut(undefined), '')
})

// Перенос длинной ссылки в карточке пульта: ни одна строка не шире блока 268 px (с запасом 256 px).
test('карточка буфера: ссылка без пробелов переносится по символам, строки не шире блока', () => {
  const url = 'https://meet.example.com/zepp-hub-review/very/long/path/that/has/no/spaces/at/all/xyz'
  const lines = clipboardLines(url)
  assert.ok(lines.length >= 2 && lines.length <= 3, 'строк: ' + lines.length)
  for (const l of lines) assert.ok(textWidth(l, TYPE.body) <= CARD_W, 'строка шире карточки: ' + l)
  assert.equal(lines.join('').replace(/…$/, ''), url.slice(0, lines.join('').replace(/…$/, '').length))
})

test('карточка с подписью: подпись и текст вместе не больше трёх строк', () => {
  const url = 'https://example.com/' + 'a'.repeat(400)
  const card = clipboardCard(url, 'Скопировано на iQOO')
  const rows = card.split('\n')
  assert.ok(rows.length <= 3, 'строк в карточке: ' + rows.length)
  assert.equal(rows[0], 'Скопировано на iQOO')
  for (const r of rows) assert.ok(textWidth(r, TYPE.body) <= CARD_W, 'строка шире карточки: ' + r)
  assert.ok(rows[rows.length - 1].endsWith('…'))
})

test('карточка без подписи: пустой буфер и обычный текст', () => {
  assert.equal(clipboardCard(''), 'Буфер пуст')
  assert.equal(clipboardCard('коротко'), 'коротко')
})
