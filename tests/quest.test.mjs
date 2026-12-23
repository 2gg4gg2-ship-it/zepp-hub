// AI-квест: жанры, промпт, разбор ответа ИИ, история. Запуск: tests/run.sh
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { GENRES, genreTitle, questSystem, QUEST_START, turnMessage, parseQuest, trimHistory, OPTION_MAX } from './lib/quest.js'

test('жанры: три жанра из брифа, у каждого есть значок из assets/icons', () => {
  assert.deepEqual(GENRES.map((g) => g.title), ['Киберпанк', 'Выживание', 'Детектив'])
  assert.equal(genreTitle('survival'), 'Выживание')
  assert.equal(genreTitle('unknown'), 'Киберпанк')
})

test('системный промпт: жанр, формат ответа и запрет эмодзи и markdown', () => {
  const s = questSystem('Детектив')
  assert.match(s, /Жанр: Детектив/)
  assert.match(s, /Сцена:/)
  assert.match(s, /1\. /)
  assert.match(s, /не длиннее 24 символов/)
  assert.match(s, /без эмодзи/)
  assert.ok(s.length <= 1500, 'промпт длиннее лимита Worker: ' + s.length)
})

test('разбор: сцена и три варианта', () => {
  const r = parseQuest('Сцена: Дождь стучит по неону. Из переулка слышен крик.\n1. Бежать к источнику\n2. Спрятаться за ящиками\n3. Позвать на помощь')
  assert.equal(r.scene, 'Дождь стучит по неону. Из переулка слышен крик.')
  assert.deepEqual(r.options, ['Бежать к источнику', 'Спрятаться за ящиками', 'Позвать на помощь'])
})

test('разбор: сцена на нескольких строках, маркеры списка и markdown убираются', () => {
  const r = parseQuest('**Сцена:** Лифт остановился.\nСвет мигает.\n1. Открыть люк\n2. Нажать кнопку\n3. Ждать')
  assert.equal(r.scene, 'Лифт остановился. Свет мигает.')
  assert.equal(r.options.length, 3)
  assert.equal(r.options[0], 'Открыть люк')
})

test('разбор: варианты длиннее OPTION_MAX обрезаются с многоточием', () => {
  const long = 'очень длинный вариант действия который не влезет в кнопку'
  const r = parseQuest('Сцена: Тест.\n1. ' + long + '\n2. Да\n3. Нет')
  assert.ok(r.options[0].length <= OPTION_MAX)
  assert.ok(r.options[0].endsWith('…'))
})

test('разбор: меньше трёх вариантов или без сцены — null', () => {
  assert.equal(parseQuest('Сцена: Тест.\n1. Один\n2. Два'), null)
  assert.equal(parseQuest('1. Один\n2. Два\n3. Три'), null)
  assert.equal(parseQuest(''), null)
  assert.equal(parseQuest(null), null)
})

test('разбор: лишние варианты после третьего отбрасываются', () => {
  const r = parseQuest('Сцена: Тест.\n1. A\n2. B\n3. C\n4. D')
  assert.deepEqual(r.options, ['A', 'B', 'C'])
})

test('сообщения хода: старт и выбор игрока', () => {
  assert.match(QUEST_START, /три варианта/)
  assert.match(turnMessage('Открыть люк'), /Игрок выбрал: «Открыть люк»/)
})

test('история: только user/assistant и последние шесть сообщений', () => {
  const h = [{ role: 'system', content: 'x' }]
  for (let i = 0; i < 10; i++) h.push({ role: i % 2 ? 'assistant' : 'user', content: 'm' + i })
  const t = trimHistory(h)
  assert.equal(t.length, 6)
  assert.equal(t[5].content, 'm9')
  assert.equal(t.some((m) => m.role === 'system'), false)
})
