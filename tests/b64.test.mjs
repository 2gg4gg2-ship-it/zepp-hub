// Base64 на часах: эталонные векторы, круговая проверка, куски. Запуск: tests/run.sh
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { encodeBytes, decodeToBytes, chunksOf } from './lib/b64.js'

const enc = (s) => encodeBytes(new TextEncoder().encode(s))

test('эталонные векторы RFC 4648', () => {
  assert.equal(enc(''), '')
  assert.equal(enc('f'), 'Zg==')
  assert.equal(enc('fo'), 'Zm8=')
  assert.equal(enc('foo'), 'Zm9v')
  assert.equal(enc('foob'), 'Zm9vYg==')
  assert.equal(enc('fooba'), 'Zm9vYmE=')
  assert.equal(enc('foobar'), 'Zm9vYmFy')
})

test('круговая проверка на случайных байтах всех длин 0..300', () => {
  for (let n = 0; n <= 300; n++) {
    const bytes = new Uint8Array(n)
    for (let i = 0; i < n; i++) bytes[i] = (i * 73 + n * 29) & 255
    const back = decodeToBytes(encodeBytes(bytes))
    assert.deepEqual(Array.from(back), Array.from(bytes), 'длина ' + n)
  }
})

test('декодирование совпадает с Node Buffer (эталон)', () => {
  const raw = Buffer.from('Привет, Zepp OS! 480×480')
  const b = decodeToBytes(raw.toString('base64'))
  assert.equal(Buffer.from(b).toString('utf8'), 'Привет, Zepp OS! 480×480')
  assert.equal(encodeBytes(new Uint8Array(raw)), raw.toString('base64'))
})

test('перевод строки и пробелы в base64 пропускаются', () => {
  const b = decodeToBytes('Zm9v\nYmFy\n')
  assert.equal(Buffer.from(b).toString('utf8'), 'foobar')
})

test('чужой символ и битая длина — ошибка, а не тихий мусор', () => {
  assert.throws(() => decodeToBytes('Zm9v!mFy'), /недопустимый/)
  assert.throws(() => decodeToBytes('Zm9vY'), /длина/)
})

test('chunksOf режет на куски и склеивается обратно', () => {
  const s = 'A'.repeat(14000)
  const parts = chunksOf(s, 6000)
  assert.deepEqual(parts.map((p) => p.length), [6000, 6000, 2000])
  assert.equal(parts.join(''), s)
  assert.deepEqual(chunksOf('', 6000), [])
})
