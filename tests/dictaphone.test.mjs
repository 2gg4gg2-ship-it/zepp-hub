// Умный диктофон: промпт, склейка кусков, конспект для Избранного. Запуск: tests/run.sh
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SUMMARY_SYSTEM, CHUNK_CHARS, SUMMARY_MAX, REC_MAX_SEC, joinParts, tidySummary, favoriteText, recLabel } from './lib/dictaphone.js'

test('системный промпт: короче лимита Worker (1500) и просит конспект и задачи', () => {
  assert.ok(SUMMARY_SYSTEM.length <= 1500, 'длина ' + SUMMARY_SYSTEM.length)
  assert.match(SUMMARY_SYSTEM, /конспект/)
  assert.match(SUMMARY_SYSTEM, /Задачи/)
  assert.match(SUMMARY_SYSTEM, /Не добавляй/)
})

test('лимиты: кусок кратен 4 (base64), запись до 10 с, конспект до 3000 символов', () => {
  assert.equal(CHUNK_CHARS % 4, 0)
  assert.equal(REC_MAX_SEC, 10)
  assert.equal(SUMMARY_MAX, 3000)
})

test('joinParts: полный набор склеивается по порядку', () => {
  assert.equal(joinParts(['ab', 'cd', 'ef'], 3), 'abcdef')
})

test('joinParts: не хватает кусков — ошибка с числом', () => {
  assert.throws(() => joinParts(['ab', undefined, 'ef'], 3), /получено 3 из 3|пустой кусок 1/)
  assert.throws(() => joinParts(['ab'], 3), /получено 1 из 3/)
  assert.throws(() => joinParts(['ab', '', 'ef'], 3), /пустой кусок 1/)
})

test('tidySummary: убирает лишние пустые строки и режет по лимиту', () => {
  assert.equal(tidySummary('  Заголовок  \n\n\n\nпункт  \n'), 'Заголовок\n\nпункт')
  const long = 'я'.repeat(5000)
  const t = tidySummary(long)
  assert.ok(t.length <= SUMMARY_MAX)
  assert.ok(t.endsWith('…'))
})

test('favoriteText: заголовок с временем и сам конспект', () => {
  const t = favoriteText('Список:\n- купить молоко', '22.12 09:15')
  assert.ok(t.startsWith('Голосовая заметка, 22.12 09:15'))
  assert.match(t, /купить молоко/)
})

test('recLabel: счётчик в пределах 0..REC_MAX_SEC', () => {
  assert.equal(recLabel(-3), 'Запись 0 из 10 с')
  assert.equal(recLabel(4.9), 'Запись 4 из 10 с')
  assert.equal(recLabel(99), 'Запись 10 из 10 с')
})
