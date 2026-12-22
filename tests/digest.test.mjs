// Утренняя сводка: разбор Open-Meteo и НБУ, строки без ИИ, разбор ответа ИИ. Запуск: tests/run.sh
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { OPEN_METEO_URL, NBU_URL, DIGEST_SYSTEM, weatherFromOpenMeteo, ratesFromNbu, factsText, plainLines, parseAiLines, wmoText } from './lib/digest.js'

test('адреса источников — как в брифе, без ключей', () => {
  assert.ok(OPEN_METEO_URL.startsWith('https://api.open-meteo.com/v1/forecast?'))
  assert.match(OPEN_METEO_URL, /latitude=46\.48&longitude=30\.72/)
  assert.match(OPEN_METEO_URL, /current=temperature_2m,wind_speed_10m,weather_code/)
  assert.match(OPEN_METEO_URL, /hourly=precipitation_probability/)
  assert.match(OPEN_METEO_URL, /forecast_hours=6/)
  assert.equal(NBU_URL, 'https://bank.gov.ua/NBUStatService/v1/statdirectory/exchange?json')
  assert.ok(!/key|token/i.test(OPEN_METEO_URL + NBU_URL))
})

test('погода: км/ч -> м/с, вероятность осадков — максимум за 6 часов', () => {
  const w = weatherFromOpenMeteo({
    current: { temperature_2m: 6.6, wind_speed_10m: 14.4, weather_code: 3 },
    hourly: { precipitation_probability: [10, 20, 60, 5, 0, 0, 99] },
  })
  assert.equal(w.temp, 7)
  assert.equal(w.wind_ms, 4)
  assert.equal(w.desc, 'пасмурно')
  assert.equal(w.precip, 60) // 99 — седьмой час, за окно не входит
})

test('погода: нет текущих данных — null; нет почасовых — precip null', () => {
  assert.equal(weatherFromOpenMeteo({}), null)
  assert.equal(weatherFromOpenMeteo({ current: { temperature_2m: 'x' } }), null)
  const w = weatherFromOpenMeteo({ current: { temperature_2m: -2, weather_code: 71 } })
  assert.equal(w.precip, null)
  assert.equal(w.wind_ms, null)
  assert.equal(w.desc, 'снег')
})

test('WMO: неизвестный код — общее слово', () => {
  assert.equal(wmoText(95), 'гроза')
  assert.equal(wmoText(1234), 'погода')
  assert.equal(wmoText(undefined), 'погода')
})

test('курс НБУ: USD и EUR, два знака, дата из ответа', () => {
  const r = ratesFromNbu([
    { cc: 'AUD', rate: 25.1, exchangedate: '22.12.2026' },
    { cc: 'USD', rate: 41.8, exchangedate: '22.12.2026' },
    { cc: 'EUR', rate: 48.9034, exchangedate: '22.12.2026' },
  ])
  assert.deepEqual(r, { usd: '41.80', eur: '48.90', date: '22.12.2026' })
})

test('курс НБУ: нет одной из валют или мусор — null', () => {
  assert.equal(ratesFromNbu([{ cc: 'USD', rate: 41 }]), null)
  assert.equal(ratesFromNbu('oops'), null)
  assert.equal(ratesFromNbu([{ cc: 'USD', rate: 'x' }, { cc: 'EUR', rate: 1 }]), null)
})

test('факты для ИИ содержат цифры и явно помечают отсутствие данных', () => {
  const w = { temp: 7, wind_ms: 4, desc: 'пасмурно', precip: 60 }
  const r = { usd: '41.80', eur: '48.90', date: '22.12.2026' }
  const t = factsText(w, r)
  assert.match(t, /\+7 °C/)
  assert.match(t, /USD 41\.80/)
  const none = factsText(null, null)
  assert.match(none, /Погода: данных нет/)
  assert.match(none, /Курс НБУ: данных нет/)
})

test('строки без ИИ: не больше шести, содержат температуру и курс', () => {
  const lines = plainLines({ temp: -3, wind_ms: 2, desc: 'снег', precip: 40 }, { usd: '41.80', eur: '48.90', date: '22.12.2026' })
  assert.ok(lines.length <= 6)
  assert.equal(lines[0], 'Одесса: -3 °C, снег')
  assert.ok(lines.some((l) => /USD 41\.80/.test(l)))
  assert.ok(lines.some((l) => /22\.12\.2026/.test(l)))
})

test('строки без ИИ при полном отсутствии данных — честные заглушки', () => {
  const lines = plainLines(null, null)
  assert.deepEqual(lines, ['Одесса: погода недоступна', 'Курс НБУ: недоступен'])
})

test('разбор ответа ИИ: маркеры списка уходят, пустые строки — тоже', () => {
  const out = parseAiLines('- Погода: +7 °C\n\n• Ветер 4 м/с\n3) USD 41.80 грн\n')
  assert.deepEqual(out, ['Погода: +7 °C', 'Ветер 4 м/с', 'USD 41.80 грн'])
})

test('разбор ответа ИИ: меньше трёх строк — null (тогда берём строки без ИИ)', () => {
  assert.equal(parseAiLines('Одна строка'), null)
  assert.equal(parseAiLines(''), null)
})

test('разбор ответа ИИ: длинная строка режется, строк не больше шести', () => {
  const many = Array.from({ length: 10 }, (_, i) => 'строка ' + i + ' ' + 'х'.repeat(80)).join('\n')
  const out = parseAiLines(many)
  assert.equal(out.length, 6)
  assert.ok(out.every((l) => l.length <= 60))
})

test('промпт сводки короче лимита Worker и запрещает выдумки', () => {
  assert.ok(DIGEST_SYSTEM.length <= 1500)
  assert.match(DIGEST_SYSTEM, /Не выдумывай/)
})
