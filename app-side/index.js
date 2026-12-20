import { BaseSideService } from '@zeppos/zml/base-side'

// Side Service runs on the iPhone-equivalent phone (here: iQOO, inside the Zepp App).
// It is the only place with internet access, so every Worker call goes through here.
const MAX_ECHO = 65536
const MAX_HISTORY = 6
const MAX_MSG = 2000

// ⚠ Unverified: how Side Service reads Settings App values. This assumes a global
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

// ⚠ Unverified on device: that fetch() in Side Service accepts a string `body` with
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
      res('unknown method: ' + method)
    },
    onCall() {},
    onDestroy() {},
  })
)
