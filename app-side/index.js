import { BaseSideService } from '@zeppos/zml/base-side'
import { normalizeChats, normalizeMessages, TG_LIMITS } from '../lib/tg.js'
import { SUMMARY_SYSTEM, CHUNK_CHARS, joinParts, tidySummary } from '../lib/dictaphone.js'
import { clipOut } from '../lib/device.js'

// Side Service runs on the iPhone-equivalent phone (here: iQOO, inside the Zepp App).
// It is the only place with internet access, so every Worker call goes through here.
const MAX_ECHO = 65536
const MAX_HISTORY = 6
const MAX_MSG = 2000

// Unverified: how Side Service reads Settings App values. This assumes a global
// `settings.settingsStorage` object. If it is not available, the call returns null and
// the Worker tests report "Не заданы…". Record the error text in STAGE0_RESULTS.md (E8).
function readSetting(key) {
  try {
    return settings.settingsStorage.getItem(key)
  } catch (e) {
    return null
  }
}

function workerConfig() {
  const base = readSetting('workerUrl')
  const token = readSetting('workerToken')
  if (!base || !token) {
    throw new Error('Не заданы Worker URL и токен (настройки Zepp App)')
  }
  return { base: String(base).replace(/\/+$/, ''), token: String(token) }
}

// Some phone models return res.body as a string, others as an object.
function parseBody(res) {
  return typeof res.body === 'string' ? JSON.parse(res.body) : res.body
}

async function workerGet(path) {
  const cfg = workerConfig()
  const res = await fetch({
    url: cfg.base + path,
    method: 'GET',
    headers: { Authorization: 'Bearer ' + cfg.token },
  })
  return parseBody(res)
}

// Unverified on device: that fetch() in Side Service accepts a string `body` with
// method POST. Check it with the AI_CHAT test on the watch (E-AI).
async function workerPost(path, payload) {
  const cfg = workerConfig()
  const res = await fetch({
    url: cfg.base + path,
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + cfg.token,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  })
  return parseBody(res)
}

// Оставляем только короткую историю и только нужные поля: меньше байт по BLE.
function cleanHistory(raw) {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
    .slice(-MAX_HISTORY)
    .map((m) => ({ role: m.role, content: m.content.slice(0, MAX_MSG) }))
}

// ---------- Telegram: локальный мост Termux (ARCHITECTURE 5.4, D10) ----------
// Скрипт на Telethon слушает только 127.0.0.1:8765 и требует заголовок X-Bridge-Token.
// Контракт эндпоинтов (сверить со скриптом моста):
//   GET  /chats                         -> [{ id, title, unread, last }] или { chats: [...] }
//   GET  /messages?chat_id=ID&limit=N      -> [{ id, out, date, kind, text, duration, transcript }] или { messages: [...] }
//   POST /send  { chat_id, text, reply_to_msg_id } -> { ok: true, id }
// Блокер E11: Side Service может не открыть http://127.0.0.1 (документация не описывает localhost).
// Тогда на часах появится текст ошибки «Мост Termux: …», это и есть результат теста.
const TG_BRIDGE = 'http://127.0.0.1:8765'
const TG_TIMEOUT_MS = 10000 // короче таймаута часов (15 с), чтобы часы получили текст ошибки
const TG_SEND_MAX = 1000

function bridgeToken() {
  const t = readSetting('bridgeToken')
  if (!t) throw new Error('не задан токен моста (настройки Zepp App: «Токен моста Termux»)')
  return String(t)
}

function withTimeout(promise, ms) {
  let timer = null
  const guard = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('таймаут ' + ms / 1000 + ' с')), ms)
  })
  return Promise.race([promise, guard]).finally(() => clearTimeout(timer))
}

// Ответ моста: JSON. Не JSON или { ok: false } — ошибка с текстом для часов.
function parseBridge(res) {
  const raw = res.body
  let data = raw
  if (typeof raw === 'string') {
    try {
      data = JSON.parse(raw)
    } catch (e) {
      throw new Error('мост ответил не JSON: ' + raw.slice(0, 60))
    }
  }
  if (!data || data.ok === false) {
    throw new Error((data && data.error) || 'пустой ответ моста')
  }
  return data
}

async function bridge(method, path, payload, timeoutMs = TG_TIMEOUT_MS) {
  const token = bridgeToken()
  const opts = { url: TG_BRIDGE + path, method, headers: { 'X-Bridge-Token': token } }
  if (payload !== undefined) {
    opts.headers['Content-Type'] = 'application/json'
    opts.body = JSON.stringify(payload)
  }
  const res = await withTimeout(fetch(opts), timeoutMs)
  return parseBridge(res)
}

// Текст для экрана часов: что случилось и где искать причину.
function tgFail(err) {
  const msg = (err && err.message) || String(err)
  return 'Мост Termux: ' + msg + '. Запущен ли скрипт в Termux на порту 8765?'
}

let dictParts = []
let dictExpected = 0
// Карманный Shazam: свой буфер кусков (отдельно от диктофона).
let shzParts = []
let shzExpected = 0
// Распознавание на мосте: короче таймаута часов (15 с). Мост сам отвечает через 12 с.
const SHAZAM_TIMEOUT_MS = 13000

// Понятный текст для часов по коду ошибки моста.
function shazamFail(err) {
  const code = String((err && err.message) || err)
  const hints = {
    shazamio_missing: 'Нет библиотеки shazamio. В Termux выполните: pip install shazamio',
    ffmpeg_missing: 'В Termux нет ffmpeg. Выполните: pkg install ffmpeg',
    shazam_timeout: 'Распознавание заняло слишком долго, попробуйте ещё раз',
    shazam_failed: 'Shazam не ответил, попробуйте ещё раз',
    convert_failed: 'Не удалось подготовить запись',
    audio_required: 'Запись пустая',
    bad_audio: 'Запись повреждена, повторите',
    audio_too_long: 'Запись слишком длинная',
  }
  return hints[code] || tgFail(err)
}

AppSideService(
  BaseSideService({
    onInit() {
      console.log('[hub-test] side init')
    },
    onRun() {},
    onRequest(req, res) {
      const method = req && req.method
      const params = (req && req.params) || {}
      const size = Math.min(Math.max(Number(params.size) || 1024, 1), MAX_ECHO)

      if (method === 'PING') {
        return res(null, { pong: Date.now() })
      }
      if (method === 'ECHO') {
        // Local echo: measures BLE transfer only, no internet involved.
        return res(null, { ok: true, data: 'x'.repeat(size) })
      }
      if (method === 'WORKER_HEALTH') {
        workerGet('/health')
          .then((body) => res(null, body))
          .catch((err) => res(String((err && err.message) || err)))
        return
      }
      if (method === 'WORKER_ECHO') {
        // Full path: watch -> phone -> internet -> Worker -> back.
        workerGet('/echo?size=' + size)
          .then((body) => res(null, body))
          .catch((err) => res(String((err && err.message) || err)))
        return
      }
      if (method === 'AI_CHAT') {
        // Модуль 1: { message, history } -> { ok, reply, provider } или { ok:false, error }.
        const message = String(params.message || '').slice(0, MAX_MSG)
        if (!message.trim()) {
          return res(null, { ok: false, error: 'пустое сообщение' })
        }
        // system необязателен: квест передаёт свой промпт, чат — обычный.
        const system = typeof params.system === 'string' && params.system.trim() ? params.system.slice(0, 1500) : null
        const payload = { message, history: cleanHistory(params.history) }
        if (system) payload.system = system
        workerPost('/ai/chat', payload)
          .then((body) => res(null, body))
          .catch((err) => res(String((err && err.message) || err)))
        return
      }
      if (method === 'WEB_SEARCH') {
        // Модуль 2: { q } -> { ok, query, provider, results: [{title, url, snippet}] }.
        const q = String(params.q || '').trim().slice(0, 200)
        if (!q) return res(null, { ok: false, error: 'пустой запрос' })
        workerGet('/web/search?q=' + encodeURIComponent(q))
          .then((body) => res(null, body))
          .catch((err) => res(String((err && err.message) || err)))
        return
      }
      if (method === 'WEB_READ') {
        // Модуль 2: { url, from } -> { ok, title, url, from, total, next, blocks: [...] }.
        const target = String(params.url || '').slice(0, 2000)
        const from = Math.max(0, parseInt(params.from, 10) || 0)
        if (!target) return res(null, { ok: false, error: 'пустой адрес' })
        workerGet('/web/read?url=' + encodeURIComponent(target) + '&from=' + from)
          .then((body) => res(null, body))
          .catch((err) => res(String((err && err.message) || err)))
        return
      }
      if (method === 'TG_CHATS') {
        bridge('GET', '/chats')
          .then((data) => res(null, { ok: true, chats: normalizeChats(data) }))
          .catch((err) => res(tgFail(err)))
        return
      }
      if (method === 'TG_MESSAGES') {
        // { chat, limit } -> { ok, messages: [...] }. Лимит и длина ответа ограничены: BLE ≤ 8 КБ (E5).
        const chat = String(params.chat || '').trim()
        if (!chat) return res(null, { ok: false, error: 'не выбран чат' })
        const limit = Math.min(TG_LIMITS.messages, Math.max(1, parseInt(params.limit, 10) || TG_LIMITS.messages))
        bridge('GET', '/messages?chat_id=' + encodeURIComponent(chat) + '&limit=' + limit)
          .then((data) => res(null, { ok: true, messages: normalizeMessages(data, limit) }))
          .catch((err) => res(tgFail(err)))
        return
      }
      if (method === 'TG_SEND') {
        // { chat, text, reply_to } из страницы -> мост { chat_id, text, reply_to_msg_id }. Отправка только по явному действию пользователя.
        const chat = String(params.chat || '').trim()
        const text = String(params.text || '').trim().slice(0, TG_SEND_MAX)
        if (!chat) return res(null, { ok: false, error: 'не выбран чат' })
        if (!text) return res(null, { ok: false, error: 'пустое сообщение' })
        const replyTo = params.reply_to === null || params.reply_to === undefined ? null : Number(params.reply_to) || null
        // Мост принимает целый id чата или "me" (Избранное). Строка из /chats превращается в число.
        const chatId = chat === 'me' ? 'me' : /^-?\d+$/.test(chat) ? Number(chat) : null
        if (chatId === null) return res(null, { ok: false, error: 'неверный чат' })
        bridge('POST', '/send', { chat_id: chatId, text, reply_to_msg_id: replyTo })
          .then((data) => res(null, { ok: true, id: data.id === undefined ? null : data.id }))
          .catch((err) => res(tgFail(err)))
        return
      }
      // ---------- Модуль 4, утилита 1: диктофон (кусками, потому что BLE ≤ 8 КБ на сообщение) ----------
      if (method === 'DICT_START') {
        dictParts = []
        dictExpected = Math.min(60, Math.max(1, parseInt(params.n, 10) || 0))
        return res(null, { ok: dictExpected > 0, expected: dictExpected })
      }
      if (method === 'DICT_CHUNK') {
        const i = parseInt(params.i, 10)
        const data = typeof params.data === 'string' ? params.data : ''
        if (!(i >= 0 && i < dictExpected) || data.length === 0 || data.length > CHUNK_CHARS + 64) {
          return res(null, { ok: false, error: 'плохой кусок записи' })
        }
        dictParts[i] = data
        return res(null, { ok: true, i })
      }
      if (method === 'DICT_STT') {
        // Склеиваем куски и отправляем в Worker /stt (Whisper). Куски очищаем в любом случае.
        let audio
        try {
          audio = joinParts(Array.from({ length: dictExpected }, (_, k) => dictParts[k]), dictExpected)
        } catch (err) {
          dictParts = []
          return res(null, { ok: false, error: String(err.message || err) })
        }
        dictParts = []
        workerPost('/stt', { audio })
          .then((body) => {
            if (!body || !body.ok) throw new Error((body && body.error) || 'нет ответа /stt')
            res(null, { ok: true, text: String(body.text || '').trim() })
          })
          .catch((err) => res(String((err && err.message) || err)))
        return
      }
      if (method === 'DICT_SUMMARY') {
        // Конспект: расшифровка -> Worker /ai/chat с системным промптом (4 провайдера с запасными).
        const text = String(params.text || '').trim().slice(0, 2000)
        if (!text) return res(null, { ok: false, error: 'пустая расшифровка' })
        workerPost('/ai/chat', { message: text, history: [], system: SUMMARY_SYSTEM })
          .then((body) => {
            if (!body || !body.ok) throw new Error((body && body.error) || 'нет ответа ИИ')
            res(null, { ok: true, summary: tidySummary(body.reply) })
          })
          .catch((err) => res(String((err && err.message) || err)))
        return
      }

      // ---------- Модуль 4, утилита 4: Карманный Shazam (фрагмент звука -> мост -> shazamio) ----------
      if (method === 'SHZ_START') {
        shzParts = []
        shzExpected = Math.min(40, Math.max(1, parseInt(params.n, 10) || 0))
        return res(null, { ok: shzExpected > 0, expected: shzExpected })
      }
      if (method === 'SHZ_CHUNK') {
        const i = parseInt(params.i, 10)
        const data = typeof params.data === 'string' ? params.data : ''
        if (!(i >= 0 && i < shzExpected) || data.length === 0 || data.length > CHUNK_CHARS + 64) {
          return res(null, { ok: false, error: 'плохой кусок записи' })
        }
        shzParts[i] = data
        return res(null, { ok: true, i })
      }
      if (method === 'SHZ_RECOGNIZE') {
        // Склеиваем куски и отправляем на мост. Куски очищаем в любом случае.
        let audio
        try {
          audio = joinParts(Array.from({ length: shzExpected }, (_, k) => shzParts[k]), shzExpected)
        } catch (err) {
          shzParts = []
          return res(null, { ok: false, error: String(err.message || err) })
        }
        shzParts = []
        bridge('POST', '/device/shazam', { audio }, SHAZAM_TIMEOUT_MS)
          .then((data) => res(null, data))
          .catch((err) => res(shazamFail(err)))
        return
      }

      // ---------- Модуль 4, утилита 2: пульт iQOO (Termux:API через мост) ----------
      if (method === 'DEV_STATUS') {
        bridge('GET', '/device/status')
          .then((data) => res(null, data))
          .catch((err) => res(tgFail(err)))
        return
      }
      if (method === 'DEV_CLIP_GET') {
        bridge('GET', '/device/clipboard')
          .then((data) => res(null, data))
          .catch((err) => res(tgFail(err)))
        return
      }
      if (method === 'DEV_CLIP_SET') {
        const text = clipOut(params.text)
        if (!text) return res(null, { ok: false, error: 'пустой текст' })
        bridge('POST', '/device/clipboard', { text })
          .then((data) => res(null, data))
          .catch((err) => res(tgFail(err)))
        return
      }
      if (method === 'DEV_TORCH') {
        bridge('POST', '/device/torch', { on: params.on === true })
          .then((data) => res(null, data))
          .catch((err) => res(tgFail(err)))
        return
      }

      // ---------- Модуль 4, утилита 3: утренняя сводка (Worker /digest) ----------
      if (method === 'DIGEST') {
        workerGet('/digest')
          .then((body) => res(null, body))
          .catch((err) => res(String((err && err.message) || err)))
        return
      }

      res('unknown method: ' + method)
    },
    onCall() {},
    onDestroy() {},
  })
)
