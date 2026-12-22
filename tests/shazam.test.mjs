// Карманный Shazam: разбор ответа моста, история, кодирование файла истории. Запуск: tests/run.sh
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { trackFromResponse, addHistory, historyRows, shareText, HISTORY_LIMIT } from './lib/shazam.js'
import { utf8Encode, utf8Decode, loadHistory, saveHistory } from './lib/history.js'

test('ответ моста: найден трек, не найден, ошибка', () => {
  assert.deepEqual(trackFromResponse({ ok: true, found: true, title: 'Believer', artist: 'Imagine Dragons' }),
    { found: true, title: 'Believer', artist: 'Imagine Dragons' })
  assert.deepEqual(trackFromResponse({ ok: true, found: false }), { found: false })
  assert.equal(trackFromResponse({ ok: false, error: 'shazam_missing' }), null)
  assert.equal(trackFromResponse(null), null)
  assert.deepEqual(trackFromResponse({ ok: true, found: true, title: '   ' }), { found: false })
})

test('ответ моста: длинные названия обрезаются', () => {
  const t = trackFromResponse({ ok: true, found: true, title: 'x'.repeat(200), artist: 'y' })
  assert.ok(t.title.length <= 60)
})

test('история: новый трек наверху, дубли не плодятся, список не длиннее лимита', () => {
  let list = []
  list = addHistory(list, { title: 'A', artist: 'X' }, '10:00')
  list = addHistory(list, { title: 'B', artist: 'Y' }, '10:05')
  list = addHistory(list, { title: 'A', artist: 'X' }, '10:10')
  assert.deepEqual(list.map((t) => t.title), ['A', 'B'])
  assert.equal(list[0].at, '10:10')
  for (let i = 0; i < 30; i++) list = addHistory(list, { title: 't' + i, artist: '' }, '')
  assert.equal(list.length, HISTORY_LIMIT)
})

test('строки истории и текст для Избранного', () => {
  assert.match(historyRows([])[0], /История пуста/)
  assert.deepEqual(historyRows([{ title: 'A', artist: 'X', at: '09:00' }]), ['A — X · 09:00'])
  assert.equal(shareText({ title: 'A', artist: 'X' }), 'Трек: A — X')
  assert.equal(shareText({ title: 'A', artist: '' }), 'Трек: A')
})

test('UTF-8: кодирование совпадает с Node для кириллицы, латиницы и эмодзи-кодов в тексте', () => {
  const samples = ['Привет, мир', 'Believer — Imagine Dragons', 'é ß 中文 ё']
  for (const s of samples) {
    const ours = Buffer.from(utf8Encode(s))
    assert.equal(ours.toString('utf8'), s)
    assert.deepEqual(Array.from(utf8Encode(s)), Array.from(Buffer.from(s, 'utf8')))
    assert.equal(utf8Decode(utf8Encode(s)), s)
  }
})

test('файл истории: сохранение и загрузка по кругу; мусор и ошибка чтения — пустой список', () => {
  let stored = null
  const list = [{ title: 'Кукла', artist: 'Группа', at: '12:00' }]
  assert.equal(saveHistory((b) => { stored = b }, list), true)
  assert.deepEqual(loadHistory(() => stored), list)
  assert.deepEqual(loadHistory(() => null), [])
  assert.deepEqual(loadHistory(() => utf8Encode('не json')), [])
  assert.deepEqual(loadHistory(() => { throw new Error('io') }), [])
  assert.equal(saveHistory(() => { throw new Error('disk full') }, list), false)
})
