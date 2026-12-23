import { test } from 'node:test'
import assert from 'node:assert/strict'
import { measureBubble } from './lib/bubble.js'
import { normalizeMessages, TG_LIMITS } from './lib/tg.js'
import { parseQuest } from './lib/quest.js'

test('пузырь сообщает об обрезке', () => {
  assert.equal(measureBubble('короткий текст', 300, { maxLines: 4 }).cut, false)
  assert.equal(measureBubble('длинное слово '.repeat(40), 300, { maxLines: 4 }).cut, true)
})

test('длинное сообщение Telegram помечено и заканчивается многоточием', () => {
  const [m, s] = normalizeMessages([{ id: 1, text: 'а'.repeat(500) }, { id: 2, text: 'да' }])
  assert.equal(m.cut, true)
  assert.equal(m.text.length, TG_LIMITS.text)
  assert.ok(m.text.endsWith('…'))
  assert.equal(s.cut, false)
})

test('квест: строка с тире остаётся сценой, варианты только нумерованные', () => {
  const q = parseQuest('Ночь в порту.\n- Кто здесь? — шепчет рация.\n1. Ответить\n2. Молчать\n3. Уйти')
  assert.deepEqual(q.options, ['Ответить', 'Молчать', 'Уйти'])
  assert.ok(q.scene.includes('шепчет рация'))
})
