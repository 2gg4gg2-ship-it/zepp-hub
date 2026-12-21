// Проверки чистой логики: пузыри, раскладка ленты, Telegram, строки списка. Запуск: tests/run.sh
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { measureBubble, stackFromBottom, BUBBLE } from './lib/bubble.js'
import { normalizeChats, normalizeMessages, kindOf, isCircleMedia, bodyOf, fmtClock, fmtDuration, TG_LIMITS } from './lib/tg.js'
import { typeConfig, ROW } from './lib/rows.js'
import { textWidth } from './lib/text.js'
import { rectInSafe } from './lib/theme.js'

const CHAT = { top: 100, bottom: 300, leftX: 100, rightX: 350 }
const THREAD = { top: 100, bottom: 256, leftX: 112, rightX: 372 }

test('measureBubble: текст не шире maxW и не выше maxLines', () => {
  const long = 'Слово '.repeat(200)
  const b = measureBubble(long, 260, { maxLines: 4 })
  assert.ok(b.lines.length <= 4)
  assert.ok(b.w <= 260)
  assert.ok(b.lines.every((l) => textWidth(l, BUBBLE.size) <= 260 - 2 * BUBBLE.padX + 0.01))
  assert.ok(b.lines[b.lines.length - 1].endsWith('…'))
})

test('measureBubble: пустой текст даёт одну строку и ненулевую высоту', () => {
  const b = measureBubble('', 260)
  assert.equal(b.lines.length, 1)
  assert.ok(b.bodyH > 0)
})

test('measureBubble: короткий текст — узкий пузырь', () => {
  const b = measureBubble('Ок', 260)
  assert.ok(b.w < 100)
  assert.equal(b.lines.length, 1)
})

test('stackFromBottom: новые внизу, старые выше, порядок хронологический', () => {
  const items = [
    { mine: false, w: 100, h: 40 },
    { mine: true, w: 120, h: 40 },
    { mine: false, w: 90, h: 40 },
  ]
  const { placed } = stackFromBottom(items, { ...CHAT })
  assert.equal(placed.length, 3)
  assert.deepEqual(placed.map((p) => p.index), [0, 1, 2])
  assert.ok(placed[0].y < placed[1].y && placed[1].y < placed[2].y)
  assert.equal(placed[2].y + placed[2].h, CHAT.bottom)
})

test('stackFromBottom: свои — справа вплотную к rightX, чужие — от leftX', () => {
  const items = [
    { mine: false, w: 100, h: 40 },
    { mine: true, w: 120, h: 40 },
  ]
  const { placed } = stackFromBottom(items, { ...CHAT })
  assert.equal(placed[0].x, CHAT.leftX)
  assert.equal(placed[1].x + placed[1].w, CHAT.rightX)
})

test('stackFromBottom: блоки не выходят за верх вида, лишние отбрасываются', () => {
  const items = Array.from({ length: 20 }, () => ({ mine: false, w: 100, h: 60 }))
  const { placed, moreAbove } = stackFromBottom(items, { ...CHAT })
  assert.ok(placed.length < 20)
  assert.equal(moreAbove, true)
  assert.ok(placed.every((p) => p.y >= CHAT.top))
  assert.ok(placed.every((p) => p.y + p.h <= CHAT.bottom))
})

test('stackFromBottom: skip прокручивает назад, moreBelow появляется', () => {
  const items = [1, 2, 3, 4].map((i) => ({ mine: false, w: 100, h: 40, id: i }))
  const r = stackFromBottom(items, { ...CHAT, skip: 2 })
  assert.deepEqual(r.placed.map((p) => p.item.id), [1, 2])
  assert.equal(r.moreBelow, true)
  assert.equal(stackFromBottom(items, { ...CHAT }).moreBelow, false)
})

test('stackFromBottom: пустой список и skip за пределом не падают', () => {
  assert.equal(stackFromBottom([], { ...CHAT }).placed.length, 0)
  assert.equal(stackFromBottom([{ mine: false, w: 1, h: 1 }], { ...CHAT, skip: 9 }).placed.length, 0)
})

test('ЗОНА: пузыри чата (поле 100..350, 100..300) целиком в безопасной зоне круга', () => {
  const texts = ['Ок', 'Посмотри, что нашла на сайте, очень интересно', 'Слово '.repeat(60), 'Да. Нет. Может быть.']
  for (let n = 1; n <= texts.length; n++) {
    const items = texts.slice(0, n).map((t, i) => {
      const b = measureBubble(t, 250, { maxLines: 6 })
      return { mine: i % 2 === 1, w: b.w, h: b.bodyH }
    })
    for (const p of stackFromBottom(items, { ...CHAT }).placed) {
      assert.ok(rectInSafe(p.x, p.y, p.w, p.h), `пузырь вне безопасной зоны: ${JSON.stringify(p)}`)
    }
  }
})

test('ЗОНА: блоки ветки Telegram (112..372, 100..256) и карточки 260×140 — в безопасной зоне', () => {
  const items = [
    { mine: false, w: 260, h: 140, kind: 'card' },
    { mine: true, w: 200, h: 60, kind: 'bubble' },
    { mine: false, w: 260, h: 140, kind: 'card' },
  ]
  const { placed } = stackFromBottom(items, { ...THREAD })
  assert.ok(placed.length >= 1)
  for (const p of placed) assert.ok(rectInSafe(p.x, p.y, p.w, p.h), JSON.stringify(p))
})

test('kindOf: известные типы сохраняются, неизвестные — other', () => {
  assert.equal(kindOf('voice'), 'voice')
  assert.equal(kindOf('video_note'), 'video_note')
  assert.equal(kindOf(undefined), 'text')
  assert.equal(kindOf('Photo'), 'photo')
  assert.equal(kindOf('animation'), 'other')
})

test('isCircleMedia: только голосовые и кружки', () => {
  assert.equal(isCircleMedia({ kind: 'voice' }), true)
  assert.equal(isCircleMedia({ kind: 'video_note' }), true)
  assert.equal(isCircleMedia({ kind: 'photo' }), false)
  assert.equal(isCircleMedia({ kind: 'video' }), false)
})

test('bodyOf: текст или метка медиа, без пустых пузырей', () => {
  assert.equal(bodyOf({ kind: 'text', text: '  Привет\n  мир ' }), 'Привет мир')
  assert.equal(bodyOf({ kind: 'photo', text: '' }), '[фото]')
  assert.equal(bodyOf({ kind: 'text', text: '' }), '')
})

test('normalizeChats: принимает массив и объект {chats}, отбрасывает без id, режет длину', () => {
  const raw = {
    chats: [
      { id: 1, title: 'Анна', unread: 2, last: 'Привет' },
      { title: 'без id' },
      { id: '', title: 'пустой id' },
      { id: 3, title: 'Т'.repeat(100), unread: -4, last: 'x'.repeat(200) },
    ],
  }
  const out = normalizeChats(raw)
  assert.equal(out.length, 2)
  assert.deepEqual(out[0], { id: '1', title: 'Анна', unread: 2, last: 'Привет' })
  assert.ok(out[1].title.length <= TG_LIMITS.title)
  assert.equal(out[1].unread, 0)
  assert.ok(out[1].last.length <= TG_LIMITS.snip)
})

test('normalizeChats: мусор на входе даёт пустой список, а не ошибку', () => {
  assert.deepEqual(normalizeChats(null), [])
  assert.deepEqual(normalizeChats('oops'), [])
  assert.deepEqual(normalizeChats({ chats: 5 }), [])
})

test('normalizeChats: не больше TG_LIMITS.chats', () => {
  const many = Array.from({ length: 50 }, (_, i) => ({ id: i, title: 't' + i }))
  assert.equal(normalizeChats(many).length, TG_LIMITS.chats)
})

test('normalizeMessages: сохраняет хронологию и берёт последние limit штук', () => {
  const raw = Array.from({ length: 30 }, (_, i) => ({ id: i + 1, text: 'м' + i, date: 1000 + i }))
  const out = normalizeMessages(raw, 5)
  assert.equal(out.length, 5)
  assert.deepEqual(out.map((m) => m.id), ['26', '27', '28', '29', '30'])
})

test('normalizeMessages: поля, типы и обрезка текста', () => {
  const out = normalizeMessages([{ id: 9, out: 1, date: '1700000000', kind: 'voice', duration: '12.4', transcript: 'T'.repeat(999) }])
  assert.equal(out[0].id, '9')
  assert.equal(out[0].out, true)
  assert.equal(out[0].date, 1700000000)
  assert.equal(out[0].kind, 'voice')
  assert.equal(out[0].duration, 12)
  assert.ok(out[0].transcript.length <= TG_LIMITS.text)
})

test('normalizeMessages: без id отбрасывается, мусор не падает', () => {
  assert.deepEqual(normalizeMessages([{ text: 'нет id' }, null, 'x']), [])
  assert.deepEqual(normalizeMessages(undefined), [])
})

test('fmtDuration: м:сс', () => {
  assert.equal(fmtDuration(0), '0:00')
  assert.equal(fmtDuration(12), '0:12')
  assert.equal(fmtDuration(125), '2:05')
  assert.equal(fmtDuration(-3), '0:00')
})

test('fmtClock: формат ЧЧ:ММ, ноль — пустая строка', () => {
  assert.match(fmtClock(1700000000), /^\d\d:\d\d$/)
  assert.equal(fmtClock(0), '')
})

test('typeConfig: по строке на диапазон, активная строка — ROW.FOCUS', () => {
  const cfg = typeConfig(3, 1)
  assert.deepEqual(cfg, [
    { start: 0, end: 0, type_id: ROW.NORMAL },
    { start: 1, end: 1, type_id: ROW.FOCUS },
    { start: 2, end: 2, type_id: ROW.NORMAL },
  ])
  assert.deepEqual(typeConfig(0, 0), [])
  assert.ok(typeConfig(2).every((c) => c.type_id === ROW.NORMAL))
})

// ---- полировка: панель, строки чатов, аватары, отступы ----
import { avatarColor, initialOf } from './lib/tg.js'
import { rectInSafe as inSafe } from './lib/theme.js'

test('avatarColor: детерминирован и берётся из палитры', () => {
  const palette = ['#E17076', '#7BC862', '#E5CA77', '#65AADD', '#A695E7', '#EE7AAE', '#6EC9CB']
  assert.ok(palette.includes(avatarColor('42')))
  assert.equal(avatarColor('42'), avatarColor('42'))
})

test('initialOf: первая буква заглавная, пустое имя — «?»', () => {
  assert.equal(initialOf('анна'), 'А')
  assert.equal(initialOf('  Work '), 'W')
  assert.equal(initialOf(''), '?')
})

test('панель: две симметричные кнопки 136×52 внутри безопасной зоны и центрированы', () => {
  const left = { x: 100, y: 324, w: 136, h: 52 }
  const right = { x: 244, y: 324, w: 136, h: 52 }
  assert.ok(inSafe(left.x, left.y, left.w, left.h))
  assert.ok(inSafe(right.x, right.y, right.w, right.h))
  assert.equal(left.x - 0, 480 - (right.x + right.w)) // отступы слева и справа равны (100 и 100)
  assert.equal(right.x - (left.x + left.w), 8) // зазор 8 px
})

test('строки чатов: три карточки 300×72 по y 108/188/268 целиком в безопасной зоне', () => {
  for (let k = 0; k < 3; k++) {
    const y = 108 + k * 80
    assert.ok(inSafe(90, y, 300, 72), `строка ${k} вне зоны`)
  }
})

test('пузыри ИИ-чата 80..400 (maxW 300) и ленты Telegram 100..380 — в безопасной зоне', () => {
  const items = [
    { mine: false, w: 300, h: 110 },
    { mine: true, w: 300, h: 80 },
    { mine: false, w: 240, h: 60 },
  ]
  for (const p of stackFromBottom(items, { top: 100, bottom: 312, leftX: 80, rightX: 400 }).placed) {
    assert.ok(inSafe(p.x, p.y, p.w, p.h), JSON.stringify(p))
  }
  for (const p of stackFromBottom(items, { top: 100, bottom: 312, leftX: 100, rightX: 380 }).placed) {
    assert.ok(inSafe(p.x, p.y, p.w, p.h), JSON.stringify(p))
  }
})

test('отступы пузыря: 16 px по горизонтали, 12 по вертикали', () => {
  assert.equal(BUBBLE.padX, 16)
  assert.equal(BUBBLE.padY, 12)
})
