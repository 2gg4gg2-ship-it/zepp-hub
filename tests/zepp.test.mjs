// Проверки дизайн-системы и раскладки клавиатуры в Node. Запуск: node --test zepp.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from './lib/theme.js'
import * as K from './lib/kbd.js'
import { fitLines, textWidth } from './lib/text.js'

const { SCREEN, SAFE_R, TAP_MIN, rectInSafe, centerRow, chordWidth, ringAngles, safeSpan } = T

// Все клавиши слота, видимые в данном состоянии.
function visible(slots) {
  return slots.filter(Boolean)
}

test('круг 480×480 и безопасная зона 24 px', () => {
  assert.equal(SCREEN.W, 480)
  assert.equal(SCREEN.R, 240)
  assert.equal(SAFE_R, 216)
  assert.equal(chordWidth(240), 480)
  assert.equal(chordWidth(0), 0)
  assert.equal(chordWidth(-5), 0)
  assert.equal(TAP_MIN, 56)
})

test('rectInSafe: угол за пределом зоны не проходит', () => {
  assert.equal(rectInSafe(240 - 100, 240 - 100, 200, 200), true)
  assert.equal(rectInSafe(0, 0, 40, 40), false)
  // Верхний левый угол дальше 216 от центра, хотя сам прямоугольник виден на экране.
  assert.equal(rectInSafe(30, 30, 100, 100), false)
})

test('centerRow центрирует ряд и даёт целые x', () => {
  const xs = centerRow([33, 33, 33], 3)
  // Общая ширина 105, левый край 240 − 52.5 = 187.5 -> 188.
  assert.deepEqual(xs, [188, 224, 260])
  for (const x of xs) assert.equal(Number.isInteger(x), true)
})

test('safeSpan: ширина ряда ограничена самой далёкой строкой', () => {
  const s = safeSpan(164, 200)
  // dy = 76, half = sqrt(216² − 76²) ≈ 202.2
  assert.ok(Math.abs(s.right - s.left - 404.4) < 0.5)
  assert.equal(safeSpan(0, 10), null)
})

test('ringAngles: от 12 часов, полный круг не совпадает с началом', () => {
  assert.deepEqual(ringAngles(0), { start_angle: -90, end_angle: -90 })
  const half = ringAngles(0.5)
  assert.equal(half.start_angle, -90)
  assert.ok(Math.abs(half.end_angle - 89.95) < 0.01)
  assert.ok(ringAngles(1).end_angle < 270)
  assert.equal(ringAngles(5).end_angle, ringAngles(1).end_angle)
  assert.equal(ringAngles(-1).end_angle, -90)
})

test('letterCase: регистр по умолчанию и Shift', () => {
  assert.equal(K.letterCase('Й', 'ru', false), 'Й')
  assert.equal(K.letterCase('Й', 'ru', true), 'й')
  assert.equal(K.letterCase('Q', 'en', false), 'q')
  assert.equal(K.letterCase('Q', 'en', true), 'Q')
  assert.equal(K.letterCase('?', 'ru', true), '?')
})

test('раскладки: RU 11/11/10, UK 11/11/10 (Ґ на странице знаков), EN 10/9/7', () => {
  const k = (lang) => K.newKbd(lang)
  const rowsOf = (lang) => {
    const s = K.layoutFor(k(lang))
    const letters = s.slice(0, K.LETTER_SLOTS).filter(Boolean)
    const ys = [...new Set(letters.map((x) => x.y))].sort((a, b) => a - b)
    return ys.map((y) => letters.filter((x) => x.y === y).length)
  }
  assert.deepEqual(rowsOf('ru'), [11, 11, 10])
  assert.deepEqual(rowsOf('uk'), [11, 11, 10])
  assert.deepEqual(rowsOf('en'), [10, 9, 7])
})

test('RU: строки совпадают с брифом', () => {
  const s = K.layoutFor(K.newKbd('ru')).slice(0, K.LETTER_SLOTS).filter(Boolean)
  const row = (y) => s.filter((x) => x.y === y).map((x) => x.label).join('')
  assert.equal(row(K.KEY_LETTER.rows[0]), 'ЙЦУКЕНГШЩЗХ')
  assert.equal(row(K.KEY_LETTER.rows[1]), 'ФЫВАПРОЛДЖЭ')
  assert.equal(row(K.KEY_LETTER.rows[2]), 'ЯЧСМИТЬБЮ?')
})

test('все клавиши во всех режимах внутри безопасной зоны', () => {
  for (const lang of ['ru', 'uk', 'en']) {
    for (const mode of ['letters', 'sym', 'sym2']) {
      const kb = K.newKbd(lang)
      kb.mode = mode
      for (const shift of [false, true]) {
        kb.shift = shift
        for (const voice of ['idle', 'listening']) {
          kb.voice = voice
          for (const draft of ['', 'текст']) {
            kb.draft = draft
            for (const s of visible(K.layoutFor(kb))) {
              assert.equal(
                rectInSafe(s.x, s.y, s.w, s.h),
                true,
                `${lang}/${mode}/shift=${shift}: ${s.label} (${s.x},${s.y},${s.w},${s.h}) вне зоны`
              )
            }
          }
        }
      }
    }
  }
})

test('служебные и нижние клавиши не меньше 40×48 (запрос заказчика)', () => {
  for (const lang of ['ru', 'uk', 'en']) {
    for (const mode of ['letters', 'sym', 'sym2']) {
      const kb = K.newKbd(lang)
      kb.mode = mode
      const s = K.layoutFor(kb)
      for (let i = K.LETTER_SLOTS; i < K.POOL; i++) {
        if (!s[i]) continue
        assert.ok(s[i].w >= 40 && s[i].h >= 48, `слот ${i} ${s[i].label}: ${s[i].w}крестик${s[i].h}`)
      }
    }
  }
})

test('буквенные клавиши в одном ряду не перекрываются', () => {
  for (const lang of ['ru', 'uk', 'en']) {
    const s = K.layoutFor(K.newKbd(lang)).slice(0, K.LETTER_SLOTS).filter(Boolean)
    const ys = [...new Set(s.map((x) => x.y))]
    for (const y of ys) {
      const row = s.filter((x) => x.y === y).sort((a, b) => a.x - b.x)
      for (let i = 1; i < row.length; i++) {
        assert.ok(row[i].x >= row[i - 1].x + row[i - 1].w, `${lang} ряд ${y}: перекрытие`)
      }
    }
  }
})

test('нижний ряд: Shift, голос, язык, пробел, отправка — в одну линию', () => {
  const s = K.layoutFor(K.newKbd('ru'))
  const bottom = s.slice(K.LETTER_SLOTS + 2)
  assert.equal(bottom.length, 5)
  assert.ok(bottom.every((x) => x.y === K.BOTTOM.y))
  assert.deepEqual(bottom.map((x) => x.action.t), ['shift', 'voice', 'lang', 'space', 'send'])
})

test('отправка: пустое поле — иконка крестика, с текстом — галочка (подписи нет, иконка PNG)', () => {
  const kb = K.newKbd('ru')
  const empty = K.layoutFor(kb)[K.LETTER_SLOTS + 6]
  assert.equal(empty.label, '')
  assert.equal(empty.icon, 'close')
  kb.draft = 'привет'
  const full = K.layoutFor(kb)[K.LETTER_SLOTS + 6]
  assert.equal(full.label, '')
  assert.equal(full.icon, 'check')
  assert.equal(K.press(kb, full.action), 'send')
})

test('press: буквы, Shift, стирание, режимы', () => {
  const kb = K.newKbd('en')
  K.press(kb, { t: 'char', ch: 'A' })
  assert.equal(kb.draft, 'a')
  K.press(kb, { t: 'shift' })
  K.press(kb, { t: 'char', ch: 'B' })
  assert.equal(kb.draft, 'aB')
  assert.equal(kb.shift, false)
  K.press(kb, { t: 'del' })
  assert.equal(kb.draft, 'a')
  K.press(kb, { t: 'mode', to: 'sym' })
  K.press(kb, { t: 'char', ch: '1' })
  assert.equal(kb.draft, 'a1')
  assert.equal(kb.mode, 'sym')
})

test('press: язык по кругу RU -> UK -> EN -> RU', () => {
  const kb = K.newKbd('ru')
  K.press(kb, { t: 'lang' })
  assert.equal(kb.lang, 'uk')
  K.press(kb, { t: 'lang' })
  assert.equal(kb.lang, 'en')
  K.press(kb, { t: 'lang' })
  assert.equal(kb.lang, 'ru')
})

test('голос: первое нажатие — старт, второе — вставка', () => {
  const kb = K.newKbd('ru')
  assert.equal(K.press(kb, { t: 'voice' }), 'voice-start')
  kb.voice = 'listening'
  assert.equal(K.press(kb, { t: 'voice' }), 'voice-read')
})

test('черновик ограничен MAX_DRAFT', () => {
  const kb = K.newKbd('en')
  kb.draft = 'x'.repeat(K.MAX_DRAFT)
  K.press(kb, { t: 'char', ch: 'A' })
  assert.equal(kb.draft.length, K.MAX_DRAFT)
})

test('inputText: пусто — подсказка, длинный текст — хвост', () => {
  assert.equal(K.inputText(''), 'Текст…')
  assert.equal(K.inputText('короткий'), 'короткий')
  const long = K.inputText('abcdefghijklmnopqrstuvwxyz')
  assert.equal(long.startsWith('…'), true)
  assert.equal(long.length, 11)
})

test('нормализация языка: ua -> uk, неизвестное -> ru', () => {
  assert.equal(K.newKbd('ua').lang, 'uk')
  assert.equal(K.newKbd('xx').lang, 'ru')
  assert.equal(K.nextLang('en'), 'ru')
})

test('fitLines: строки не шире maxWidth, длинная ссылка режется без потерь', () => {
  const lines = fitLines('Привет мир, это длинная строка текста для проверки переноса', 200, 22)
  for (const l of lines) assert.ok(textWidth(l, 22) <= 200, l)
  assert.ok(lines.length >= 2)
  const url = fitLines('https://example.com/' + 'a'.repeat(80), 150, 20)
  for (const l of url) assert.ok(textWidth(l, 20) <= 150, l)
  assert.equal(url.join(''), 'https://example.com/' + 'a'.repeat(80))
})

test('fitLines: maxLines обрезает с многоточием в пределах ширины', () => {
  const capped = fitLines('слово '.repeat(50), 120, 22, 3)
  assert.equal(capped.length, 3)
  assert.ok(capped[2].endsWith('…'))
  assert.ok(textWidth(capped[2], 22) <= 120)
})

test('поле ввода выше первого ряда букв', () => {
  assert.ok(K.INPUT.y + K.INPUT.h < K.KEY_LETTER.rows[0])
})
