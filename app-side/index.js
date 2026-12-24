import { BaseSideService } from '@zeppos/zml/base-side'
import { normalizeChats, normalizeMessages, TG_LIMITS } from '../lib/tg.js'
import { SUMMARY_SYSTEM, CHUNK_CHARS, joinParts, tidySummary } from '../lib/dictaphone.js'
import { clipOut } from '../lib/device.js'

// Side Service runs on the iPhone-equivalent phone (here: iQOO, inside the Zepp App).
// It is the only place with internet access, so every Worker call goes through here.
const MAX_ECHO = 65536
const WORKER_TIMEOUT_MS = 30000 // Worker ждём не дольше 30 с (кнопки «Отмена» на экранах ожидания пока нет)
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
  if (typeof res.body !== 'string') return res.body
  try {
    return JSON.parse(res.body)
  } catch (e) {
    throw new Error('Worker вернул не JSON: ' + res.body.slice(0, 80))
  }
}

async function workerGet(path) {
  const cfg = workerConfig()
  const res = await withTimeout(
    fetch({
      url: cfg.base + path,
      method: 'GET',
      headers: { Authorization: 'Bearer ' + cfg.token },
    }),
    WORKER_TIMEOUT_MS
  )
  return parseBody(res)
}

// Unverified on device: that fetch() in Side Service accepts a string `body` with
// method POST. Check it with the AI_CHAT test on the watch (E-AI).
async function workerPost(path, payload) {
  const cfg = workerConfig()
  const res = await withTimeout(
    fetch({
      url: cfg.base + path,
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + cfg.token,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    }),
    WORKER_TIMEOUT_MS
  )
  return parseBody(res)
}

// ---- Kairema на телефоне (127.0.0.1:8766): сначала он, при отказе — резервный Worker ----
// Проверено на устройстве: /health с телефона отвечает. Вызовы из Side Service (E-AI) проверяются AI_CHAT на часах.
const KAIREMA = 'http://127.0.0.1:8766'
const KAIREMA_HEALTH_MS = 1500
const KAIREMA_POLL_MS = 500
const KAIREMA_MAX_MS = 120000
const AI_SYSTEM = {
  short: 'Ты голосовой ассистент на часах. Отвечай по-русски очень коротко: 1–3 предложения, без markdown и списков.',
  long: 'Ты ассистент на часах. Отвечай по-русски подробно и понятно, простым текстом без markdown.',
  code: 'Ты ассистент на часах. Дай рабочий код с короткими пояснениями. Вне блока кода без markdown.',
}
// Роли и шаблоны: подсказка для резервного Worker (Kairema получает role и сам выбирает инструкцию).
const ROLE_HINT = {
  study: 'Объясняй по шагам, как репетитор, с короткими примерами.',
  simple: 'Объясняй максимально просто, как ребёнку.',
  translate: 'Переводи текст: на русский, если он на другом языке; иначе на английский. Только перевод.',
  brief: 'Отвечай одной короткой фразой.',
}
let aiSeq = 0 // номер текущего AI_CHAT: ответы устаревших запросов не отправляем

function sleepMs(ms) {
  return new Promise((r) => setTimeout(r, ms))
}

function secsSince(t0) {
  return Math.round((Date.now() - t0) / 100) / 10
}

// Один вызов к Kairema: { status, data }. Сетевые ошибки и таймауты бросаются как исключения.
async function kairemaCall(method, path, token, body, ms) {
  const headers = {}
  if (token) headers.Authorization = 'Bearer ' + token
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  const res = await withTimeout(
    fetch({ url: KAIREMA + path, method, headers, body: body === undefined ? undefined : JSON.stringify(body) }),
    ms
  )
  let data = {}
  try {
    data = typeof res.body === 'string' ? JSON.parse(res.body) : res.body || {}
  } catch (e) {
    data = {}
  }
  return { status: Number(res.status) || 0, data }
}

async function kairemaHealth() {
  try {
    const r = await kairemaCall('GET', '/health', '', undefined, KAIREMA_HEALTH_MS)
    return r.data.ok === true
  } catch (e) {
    return false
  }
}

// Задание создано, опрашиваем /job/{id}. Ошибка после создания задания не уводит на резерв (не платим дважды).
async function askKairema(p, token, isStale) {
  const provider = String(p.provider || readSetting('kairemaProvider') || '').trim()
  const created = await kairemaCall('POST', '/ask', token, { provider, mode: p.mode, search: p.search, q: p.message, role: p.role || '' }, 5000)
  if (!created.data.jobId) {
    const err = new Error(created.data.error || 'Kairema не приняла запрос')
    err.code = created.data.error || 'no_job'
    throw err
  }
  const id = created.data.jobId
  const until = Date.now() + KAIREMA_MAX_MS
  try {
    while (Date.now() < until) {
      await sleepMs(KAIREMA_POLL_MS)
      if (isStale()) throw new Error('отменено')
      const j = (await kairemaCall('GET', '/job/' + id, token, undefined, 3000)).data
      if (j.state === 'done') return { reply: String(j.text || ''), provider }
      if (j.state === 'failed') throw new Error(j.error || 'ошибка Kairema')
    }
    throw new Error('Kairema не ответила за 120 с')
  } catch (e) {
    e.jobCreated = true
    throw e
  }
}

// Kairema, если она жива и задан токен; иначе или при отказе до создания задания — резервный Worker.
async function askAi(p, isStale) {
  const t0 = Date.now()
  const token = String(readSetting('kairemaToken') || '').trim()
  const kairemaUp = token ? await kairemaHealth() : false
  if (kairemaUp) {
    try {
      const out = await askKairema(p, token, isStale)
      return { ok: true, reply: out.reply, source: 'kairema', provider: out.provider, secs: secsSince(t0), fallback: false }
    } catch (e) {
      if (e.code === 'search_unsupported' || e.jobCreated) throw e
    }
  }
  const body = await workerPost('/ai/chat', { message: p.message, history: p.history, system: AI_SYSTEM[p.mode] + (p.role && ROLE_HINT[p.role] ? ' ' + ROLE_HINT[p.role] : '') })
  if (!body || !body.ok) throw new Error((body && body.error) || 'резервный сервер не ответил')
  return {
    ok: true,
    reply: String(body.reply),
    source: 'worker',
    provider: body.provider || '',
    secs: secsSince(t0),
    fallback: true,
    search_ignored: p.search,
  }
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
      if (method === 'AI_STATUS') {
        // Для экрана ассистента: есть ли Kairema (токен задан и /health отвечает).
        const hasToken = Boolean(readSetting('kairemaToken'))
        kairemaHealth()
          .then((up) => res(null, { ok: true, kairema: hasToken && up, configured: hasToken }))
          .catch(() => res(null, { ok: true, kairema: false, configured: hasToken }))
        return
      }
      if (method === 'AI_PROFILE') {
        // Список провайдеров Kairema без ключей (для экрана «ИИ-провайдер»). Нет Kairema — ok:false.
        const token = String(readSetting('kairemaToken') || '').trim()
        if (!token) return res(null, { ok: false, error: 'нет токена Kairema' })
        kairemaCall('GET', '/profile', token, undefined, 3000)
          .then((r) =>
            res(
              null,
              Array.isArray(r.data.providers)
                ? { ok: true, active: String(r.data.active || ''), providers: r.data.providers.map((x) => ({ id: String(x.id), name: String(x.name || x.id) })) }
                : { ok: false, error: r.data.error || 'профиль недоступен' }
            )
          )
          .catch(() => res(null, { ok: false, error: 'Kairema недоступна' }))
        return
      }
      if (method === 'AI_CHAT') {
        // { message, history, mode, search } -> { ok, reply, source, provider, secs, fallback } или { ok:false, error }.
        const message = String(params.message || '').slice(0, MAX_MSG)
        if (!message.trim()) return res(null, { ok: false, error: 'пустое сообщение' })
        const mode = ['short', 'long', 'code'].includes(params.mode) ? params.mode : 'short'
        const my = ++aiSeq
        const role = ['study', 'simple', 'translate', 'brief'].includes(params.role) ? params.role : ''
        const p = {
          message,
          history: cleanHistory(params.history),
          mode,
          search: params.search === true,
          role,
          provider: String(params.provider || '').slice(0, 40),
        }
        askAi(p, () => my !== aiSeq)
          .then((out) => res(null, my === aiSeq ? out : { ok: false, error: 'отменено' }))
          .catch((err) => res(null, my === aiSeq ? { ok: false, error: String((err && err.message) || err) } : { ok: false, error: 'отменено' }))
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
      if (method === 'TG_TEXT' || method === 'TG_TRANSCRIBE' || method === 'TG_MEDIA') {
        const chat = String(params.chat || '').trim()
        const msgId = parseInt(params.id, 10)
        if (!/^-?\d+$/.test(chat) || !msgId) return res(null, { ok: false, error: 'неверный чат или сообщение' })
        const query = 'chat_id=' + chat + '&msg_id=' + msgId
        let job
        if (method === 'TG_TEXT') {
          // Мост отдаёт сообщения с id меньше before_id: берём одно, начиная с нужного.
          job = bridge('GET', '/messages?chat_id=' + chat + '&limit=1&before_id=' + (msgId + 1)).then((data) => {
            const msg = (data.messages || []).find((x) => Number(x.id) === msgId)
            return { ok: Boolean(msg), text: msg ? String(msg.text || '').slice(0, 1000) : '' }
          })
        } else if (method === 'TG_TRANSCRIBE') {
          job = bridge('POST', '/media/transcribe', { chat_id: Number(chat), msg_id: msgId }, 70000).then((data) => ({
            ok: true,
            text: String(data.text || '').slice(0, 1000),
          }))
        } else {
          const part = Math.max(0, parseInt(params.part, 10) || 0)
          job = bridge('GET', '/media/mp3?' + query + '&part=' + part, undefined, 60000).then((data) => ({
            ok: true,
            b64: data.b64,
            parts: data.parts,
          }))
        }
        job.then((out) => res(null, out)).catch((err) => res(tgFail(err)))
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
