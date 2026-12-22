// Утренняя сводка: разбор открытых данных и сборка строк для часов. Чистая логика без fetch.
// Worker импортирует этот файл; тесты (tests/digest.test.mjs) проверяют его в Node.
// Источники без ключей: Open-Meteo (погода, Одесса) и НБУ (официальный курс).

export const OPEN_METEO_URL =
  'https://api.open-meteo.com/v1/forecast?latitude=46.48&longitude=30.72&current=temperature_2m,wind_speed_10m,weather_code&hourly=precipitation_probability&forecast_hours=6'
export const NBU_URL = 'https://bank.gov.ua/NBUStatService/v1/statdirectory/exchange?json'

// Системный промпт: сжать данные в 5–6 коротких строк для часов.
export const DIGEST_SYSTEM =
  'Ты готовишь утреннюю сводку для часов с круглым экраном. По данным из сообщения сделай 5–6 коротких строк на русском. ' +
  'Каждая строка отдельным пунктом, до 50 символов. Без markdown, без эмодзи, без вступления и выводов. Не выдумывай чисел.'

// Код погоды WMO (Open-Meteo weather_code) -> слова по-русски.
const WMO = {
  0: 'ясно', 1: 'почти ясно', 2: 'переменная облачность', 3: 'пасмурно',
  45: 'туман', 48: 'туман с изморозью',
  51: 'морось', 53: 'морось', 55: 'морось', 56: 'ледяная морось', 57: 'ледяная морось',
  61: 'дождь', 63: 'дождь', 65: 'сильный дождь', 66: 'ледяной дождь', 67: 'ледяной дождь',
  71: 'снег', 73: 'снег', 75: 'сильный снег', 77: 'снежная крупа',
  80: 'ливень', 81: 'ливень', 82: 'сильный ливень', 85: 'снегопад', 86: 'снегопад',
  95: 'гроза', 96: 'гроза с градом', 99: 'гроза с градом',
}

export function wmoText(code) {
  const c = Number(code)
  return Object.prototype.hasOwnProperty.call(WMO, c) ? WMO[c] : 'погода'
}

// Ответ Open-Meteo -> { temp, wind_ms, desc, precip } или null, если данных нет.
// wind_speed_10m по умолчанию в км/ч: переводим в м/с. precip — максимум вероятности осадков за 6 часов.
export function weatherFromOpenMeteo(j) {
  const c = j && j.current
  if (!c) return null
  const temp = Number(c.temperature_2m)
  if (!Number.isFinite(temp)) return null
  const kmh = Number(c.wind_speed_10m)
  const wind_ms = Number.isFinite(kmh) ? Math.round((kmh / 3.6) * 10) / 10 : null
  const raw = j.hourly && Array.isArray(j.hourly.precipitation_probability) ? j.hourly.precipitation_probability : []
  const probs = raw.slice(0, 6).map(Number).filter((n) => Number.isFinite(n))
  const precip = probs.length ? Math.max(...probs) : null
  return { temp: Math.round(temp), wind_ms, desc: wmoText(c.weather_code), precip }
}

// Ответ НБУ (массив валют) -> { usd, eur, date } с двумя знаками, или null.
export function ratesFromNbu(list) {
  if (!Array.isArray(list)) return null
  const find = (cc) => list.find((x) => x && x.cc === cc)
  const usd = find('USD')
  const eur = find('EUR')
  if (!usd || !eur) return null
  const u = Number(usd.rate)
  const e = Number(eur.rate)
  if (!Number.isFinite(u) || !Number.isFinite(e)) return null
  return { usd: u.toFixed(2), eur: e.toFixed(2), date: String(usd.exchangedate || '') }
}

function signed(n) {
  return (n > 0 ? '+' : '') + n
}

// Данные -> текст для ИИ: что знаем, без выдумок.
export function factsText(w, r) {
  const parts = []
  if (w) {
    parts.push(
      'Погода в Одессе сейчас: ' + signed(w.temp) + ' °C, ' + w.desc +
        (w.wind_ms !== null ? ', ветер ' + w.wind_ms + ' м/с' : '') +
        (w.precip !== null ? ', вероятность осадков за 6 часов до ' + w.precip + '%' : '') + '.'
    )
  } else {
    parts.push('Погода: данных нет.')
  }
  if (r) parts.push('Курс НБУ на ' + r.date + ': USD ' + r.usd + ' грн, EUR ' + r.eur + ' грн.')
  else parts.push('Курс НБУ: данных нет.')
  return parts.join('\n')
}

// Строки без ИИ: всегда доступны, если данные пришли. Пустые блоки честно помечаем.
export function plainLines(w, r) {
  const lines = []
  lines.push(w ? 'Одесса: ' + signed(w.temp) + ' °C, ' + w.desc : 'Одесса: погода недоступна')
  if (w && w.wind_ms !== null) lines.push('Ветер ' + w.wind_ms + ' м/с')
  if (w && w.precip !== null) lines.push('Осадки до ' + w.precip + '% за 6 часов')
  lines.push(r ? 'USD ' + r.usd + ' грн, EUR ' + r.eur + ' грн' : 'Курс НБУ: недоступен')
  if (r && r.date) lines.push('Курс НБУ на ' + r.date)
  return lines.slice(0, 6)
}

// Ответ ИИ -> массив строк: убираем маркеры списка, пустые строки и лишнюю длину.
// Меньше трёх строк — считаем ответ негодным, тогда показываем строки без ИИ.
export function parseAiLines(text) {
  const out = String(text || '')
    .split('\n')
    .map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim())
    .filter((l) => l.length > 0)
    .map((l) => (l.length > 60 ? l.slice(0, 59) + '…' : l))
    .slice(0, 6)
  return out.length >= 3 ? out : null
}
