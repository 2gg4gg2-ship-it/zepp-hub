import { BaseSideService } from '@zeppos/zml/base-side'
import { normalizeChats, normalizeMessages, TG_LIMITS } from '../lib/tg.js'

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

async function bridge(method, path, payload) {
  const token = bridgeToken()
  const opts = { url: TG_BRIDGE + path, method, headers: { 'X-Bridge-Token': token } }
  if (payload !== undefined) {
    opts.headers['Content-Type'] = 'application/json'
    opts.body = JSON.stringify(payload)
  }
  const res = await withTimeout(fetch(opts), TG_TIMEOUT_MS)
  return parseBridge(res)
}

// Текст для экрана часов: что случилось и где искать причину.
function tgFail(err) {
  const msg = (err && err.message) || String(err)
  return 'Мост Termux: ' + msg + '. Запущен ли скрипт в Termux на порту 8765?'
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
        workerPost('/ai/chat', { message, history: cleanHistory(params.history) })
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
        bridge('POST', '/send', { chat_id: chat, text, reply_to_msg_id: replyTo })
          .then((data) => res(null, { ok: true, id: data.id === undefined ? null : data.id }))
          .catch((err) => res(tgFail(err)))
        return
      }
      res('unknown method: ' + method)
    },
    onCall() {},
    onDestroy() {},
  })
)
