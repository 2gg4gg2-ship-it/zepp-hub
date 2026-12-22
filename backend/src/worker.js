// Zepp Hub cloud endpoint (Cloudflare Worker, free plan).
// Stage 0: health, echo (payload tests), Whisper speech-to-text.
// Stage 1: AI chat through a chain of 4 OpenAI-compatible providers, with automatic fallback.
// Module 2: text browser: web search (Tavily if key is set, else Wikipedia) and page reading.
// Telegram is NOT here: it runs on the phone (see backend/telegram_bridge.py).
//
// Secrets (never in git, never in chat; set by .github/workflows/deploy-worker.yml):
//   TOKEN               -> Bearer token used by the phone (all routes except /health)
//   NVIDIA_API_KEY      -> AI provider 1
//   ORCAROUTER_API_KEY  -> AI provider 2
//   TOKENHARBOR_API_KEY -> AI provider 3
//   BAZAARLINK_API_KEY  -> AI provider 4
//   TAVILY_API_KEY      -> optional: web search via Tavily (without it, Wikipedia is used)
// Plain variables (wrangler.toml [vars]): base URL and model of each AI provider.
// Binding:
//   AI -> Workers AI, declared in wrangler.toml as [ai] binding = "AI"

import { OPEN_METEO_URL, NBU_URL, DIGEST_SYSTEM, weatherFromOpenMeteo, ratesFromNbu, factsText, plainLines, parseAiLines } from './digest.js'
import { isOgg, parseZeppFrames, zeppFramesToOgg, fromBase64, toBase64 } from './ogg.js'

// Не проверено на часах: точная модель и формат входа Whisper на Workers AI.
// Stage-0 check E6 decides whether OPUS (base64) is accepted or WAV is needed.
const WHISPER_MODEL = '@cf/openai/whisper-large-v3-turbo'
const MAX_ECHO = 65536
const MAX_AUDIO_B64 = 2_000_000

// ---------- общие помощники ----------

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  })
}

function isAuthorized(req, env) {
  const header = req.headers.get('authorization') || ''
  return Boolean(env.TOKEN) && header === `Bearer ${env.TOKEN}`
}

async function readJson(req) {
  try {
    return await req.json()
  } catch {
    return null
  }
}

// Текст ошибки для клиента: только тип и код, без тела ответа внешнего сервиса и ключей.
function errorText(e) {
  if (e && e.name === 'AbortError') return 'таймаут'
  return (e && e.message) || 'ошибка'
}

// Запрос с таймаутом. Таймер живёт, пока работает fn (важно, чтобы тело ответа тоже читалось под таймаутом).
async function withTimeout(ms, fn) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), ms)
  try {
    return await fn(controller.signal)
  } finally {
    clearTimeout(timer)
  }
}

// Ошибка с HTTP-кодом для клиента.
class HttpError extends Error {
  constructor(status, code) {
    super(code)
    this.status = status
    this.code = code
  }
}

// ---------- ИИ: цепочка провайдеров ----------

// Порядок важен: первый, который ответил, побеждает. Все четыре говорят протоколом
// OpenAI chat/completions: POST {baseUrl}/chat/completions.
// Значения по умолчанию совпадают с [vars] в wrangler.toml; переменная окружения важнее.
const PROVIDERS = [
  {
    id: 'nvidia',
    label: 'Nvidia',
    keyName: 'NVIDIA_API_KEY',
    baseVar: 'NVIDIA_BASE_URL',
    modelVar: 'NVIDIA_MODEL',
    defBase: 'https://integrate.api.nvidia.com/v1',
    defModel: 'nvidia/nemotron-3-ultra-550b-a55b',
  },
  {
    id: 'orcarouter',
    label: 'OrcaRouter',
    keyName: 'ORCAROUTER_API_KEY',
    baseVar: 'ORCAROUTER_BASE_URL',
    modelVar: 'ORCAROUTER_MODEL',
    defBase: 'https://api.orcarouter.ai/v1',
    defModel: 'deepseek/deepseek-v4.1-flash-free',
  },
  {
    id: 'tokenharbor',
    label: 'Token Harbor',
    keyName: 'TOKENHARBOR_API_KEY',
    baseVar: 'TOKENHARBOR_BASE_URL',
    modelVar: 'TOKENHARBOR_MODEL',
    defBase: 'https://tokenharbor.ai/v1',
    defModel: 'deepseek-v4.1-flash:free',
  },
  {
    id: 'bazaarlink',
    label: 'BazaarLink',
    keyName: 'BAZAARLINK_API_KEY',
    baseVar: 'BAZAARLINK_BASE_URL',
    modelVar: 'BAZAARLINK_MODEL',
    defBase: 'https://api.bazaarlink.ai/v1',
    defModel: 'deepseek/deepseek-flash-free:free',
  },
]

// Чат: ответы короткие, потому что читаются с часов.
const AI_SYSTEM =
  'Ты помощник на умных часах. Отвечай коротко: 1–3 предложения, простым текстом, ' +
  'без markdown, списков и эмодзи, на языке собеседника.'
const MAX_MSG = 2000
const MAX_HISTORY = 6
const MAX_TOKENS = 500 // reasoning-модели тратят часть лимита на рассуждения, поэтому с запасом
const PER_PROVIDER_MS = 6500 // таймаут одного провайдера: четыре по 6,5 с укладываются в общий бюджет 25 с
const CHAIN_BUDGET_MS = 25000 // общий бюджет на всю цепочку, чтобы часы не ждали вечно
const PROBE_MS = 10000
// Порядок провайдеров для сводки (/digest). Выбирать по скорости из /ai/providers?check=1.
const DIGEST_ORDER = ['nvidia', 'orcarouter', 'tokenharbor', 'bazaarlink']

// Конфиг провайдера или null, если его ключ не задан.
function providerConfig(env, p) {
  const apiKey = env[p.keyName]
  if (!apiKey) return null
  const baseUrl = String(env[p.baseVar] || p.defBase).replace(/\/+$/, '')
  return {
    id: p.id,
    label: p.label,
    apiKey,
    baseUrl,
    model: env[p.modelVar] || p.defModel,
  }
}

// Оставляем только последние реплики и только роли user/assistant.
function cleanHistory(raw) {
  if (!Array.isArray(raw)) return []
  return raw
    .filter(
      (m) =>
        m &&
        (m.role === 'user' || m.role === 'assistant') &&
        typeof m.content === 'string' &&
        m.content.trim() !== ''
    )
    .slice(-MAX_HISTORY)
    .map((m) => ({ role: m.role, content: m.content.slice(0, MAX_MSG) }))
}

// Некоторые модели пишут рассуждения прямо в текст ответа. Их на часы не отдаём.
function cleanReply(raw) {
  return String(raw || '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<think>[\s\S]*$/i, '') // незакрытый <think>: всё после него — рассуждения, на часы не отдаём
    .trim()
}

function safeHost(baseUrl) {
  try {
    return new URL(baseUrl).host
  } catch {
    return 'адрес некорректен'
  }
}

// Один вызов одного провайдера. Бросает ошибку, если ответа нет или он пустой.
async function callChat(cfg, messages, { timeoutMs, maxTokens, system = AI_SYSTEM }) {
  return withTimeout(timeoutMs, async (signal) => {
    const res = await fetch(cfg.baseUrl + '/chat/completions', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${cfg.apiKey}`,
      },
      body: JSON.stringify({
        model: cfg.model,
        messages: [{ role: 'system', content: system }, ...messages],
        max_tokens: maxTokens,
        temperature: 0.7,
        stream: false,
      }),
      signal,
    })
    if (!res.ok) throw new Error('HTTP ' + res.status)
    const data = await res.json()
    const raw = data && data.choices && data.choices[0] && data.choices[0].message
      ? data.choices[0].message.content
      : ''
    const text = cleanReply(raw)
    if (!text) throw new Error('пустой ответ')
    return text
  })
}

// Идём по цепочке. Ошибка любого провайдера (HTTP, таймаут, пустой ответ) = переход к следующему.
// Возвращает { ok, reply, provider } или { ok: false, error, attempts }. HTTP-ответа не формирует.
async function aiReply(env, messages, { system = AI_SYSTEM, budgetMs = CHAIN_BUDGET_MS, perMs = PER_PROVIDER_MS, order = null } = {}) {
  const ordered = order ? order.map((id) => PROVIDERS.find((p) => p.id === id)).filter(Boolean) : PROVIDERS
  const list = ordered.map((p) => providerConfig(env, p)).filter(Boolean)
  if (list.length === 0) return { ok: false, error: 'no AI provider key is set', attempts: [] }
  const started = Date.now()
  const attempts = []
  for (const cfg of list) {
    const left = budgetMs - (Date.now() - started)
    if (left < 2000) {
      attempts.push({ provider: cfg.id, error: 'пропущен: вышел общий бюджет времени' })
      continue
    }
    const t0 = Date.now()
    try {
      const reply = await callChat(cfg, messages, {
        timeoutMs: Math.min(perMs, left),
        maxTokens: MAX_TOKENS,
        system,
      })
      return { ok: true, reply, provider: cfg.id, tried: attempts.length + 1 }
    } catch (e) {
      attempts.push({ provider: cfg.id, error: errorText(e), ms: Date.now() - t0 })
    }
  }
  return { ok: false, error: 'all providers failed', attempts }
}

async function aiChat(env, messages, system) {
  const r = await aiReply(env, messages, system ? { system } : {})
  if (!r.ok) return json(r, r.error === 'no AI provider key is set' ? 500 : 502)
  return json(r)
}

// Статус: без probe только конфиг (ключ задан или нет). С probe=1 реальный короткий запрос
// к каждому провайдеру. Probe тратит лимиты бесплатных моделей, поэтому по умолчанию выключен.
async function providerStatus(env, probe) {
  return Promise.all(
    PROVIDERS.map(async (p) => {
      const cfg = providerConfig(env, p)
      if (!cfg) return { id: p.id, label: p.label, configured: false }
      const base = {
        id: p.id,
        label: p.label,
        configured: true,
        model: cfg.model,
        host: safeHost(cfg.baseUrl),
      }
      if (!probe) return base
      const t0 = Date.now()
      try {
        await callChat(cfg, [{ role: 'user', content: 'Ответь одним словом: ок' }], {
          timeoutMs: PROBE_MS,
          maxTokens: 300,
        })
        return { ...base, ok: true, ms: Date.now() - t0 }
      } catch (e) {
        return { ...base, ok: false, ms: Date.now() - t0, error: errorText(e) }
      }
    })
  )
}

// ---------- Браузер: поиск ----------

const WEB_UA = 'Mozilla/5.0 (compatible; ZeppHubReader/1.0; personal use)'
const SEARCH_MAX = 5
const MAX_QUERY = 200
const MAX_HTML_BYTES = 150_000 // сырой HTML сверх этого не читаем: экономим CPU (на бесплатном плане лимит 10 мс)
const MAX_TEXT_CHARS = 40_000
const BLOCK_MAX = 360 // символов в одном «блоке» для часов
const MAX_BLOCKS = 80
const BLOCKS_PER_PAGE = 12
const READ_CACHE_S = 600

function isHttpUrl(s) {
  return /^https?:\/\//i.test(String(s || ''))
}

function clip(s, n) {
  const t = String(s || '').replace(/\s+/g, ' ').trim()
  return t.length > n ? t.slice(0, n - 1) + '…' : t
}

const NAMED_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  mdash: '—', ndash: '–', hellip: '…', laquo: '«', raquo: '»',
  copy: '©', reg: '®', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“',
  bull: '•', middot: '·', times: '×', euro: '€',
}

function decodeEntities(s) {
  return String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
      return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m
    }
    const v = NAMED_ENTITIES[e.toLowerCase()]
    return v !== undefined ? v : m
  })
}

function stripTags(s) {
  return String(s || '').replace(/<[^>]*>/g, '')
}

function wikiUrl(lang, title) {
  return `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(String(title).replace(/ /g, '_'))}`
}

async function searchTavily(env, q) {
  const res = await withTimeout(10000, (signal) =>
    fetch('https://api.tavily.com/search', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${env.TAVILY_API_KEY}`,
      },
      body: JSON.stringify({ query: q, max_results: SEARCH_MAX, search_depth: 'basic' }),
      signal,
    })
  )
  if (!res.ok) throw new Error('HTTP ' + res.status)
  const data = await res.json()
  return (data.results || [])
    .slice(0, SEARCH_MAX)
    .map((r) => ({ title: clip(r.title, 160), url: String(r.url || ''), snippet: clip(r.content, 240) }))
    .filter((r) => isHttpUrl(r.url))
}

// Википедия без ключа: сначала русская, если пусто — английская.
async function searchWikipedia(q) {
  for (const lang of ['ru', 'en']) {
    const api =
      `https://${lang}.wikipedia.org/w/api.php?action=query&list=search&format=json&utf8=1` +
      `&srlimit=${SEARCH_MAX}&srsearch=${encodeURIComponent(q)}`
    const res = await withTimeout(8000, (signal) =>
      fetch(api, { headers: { 'user-agent': WEB_UA }, signal })
    )
    if (!res.ok) throw new Error(`wikipedia ${lang}: HTTP ${res.status}`)
    const data = await res.json()
    const items = (data.query && data.query.search) || []
    if (items.length) {
      return items.slice(0, SEARCH_MAX).map((it) => ({
        title: clip(it.title, 160),
        url: wikiUrl(lang, it.title),
        snippet: clip(decodeEntities(stripTags(it.snippet)), 240),
      }))
    }
  }
  return []
}

// Tavily, если задан ключ и он ответил. Иначе Wikipedia. Причины сбоев возвращаем для отладки.
async function webSearch(env, q) {
  const attempts = []
  if (env.TAVILY_API_KEY) {
    try {
      const results = await searchTavily(env, q)
      if (results.length) return { provider: 'tavily', results, attempts }
      attempts.push('tavily: пусто')
    } catch (e) {
      attempts.push('tavily: ' + errorText(e))
    }
  }
  try {
    const results = await searchWikipedia(q)
    return { provider: 'wikipedia', results, attempts }
  } catch (e) {
    attempts.push('wikipedia: ' + errorText(e))
    return { provider: null, results: [], attempts }
  }
}

// ---------- Браузер: чтение страницы ----------

// Не открываем локальные и внутренние адреса: страницу может подсунуть кто угодно.
function isPrivateHost(hostname) {
  const host = hostname.toLowerCase()
  if (host === 'localhost' || host === '0.0.0.0') return true
  if (host.endsWith('.local') || host.endsWith('.internal')) return true
  if (host.startsWith('[') || host.includes(':')) return true // IPv6 не читаем
  return (
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host)
  )
}

function checkTarget(raw) {
  let u
  try {
    u = new URL(raw)
  } catch {
    throw new HttpError(400, 'bad_url')
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new HttpError(400, 'bad_url')
  if (isPrivateHost(u.hostname)) throw new HttpError(403, 'blocked_host')
  return u
}

// Читает тело ответа не больше max байт. Дальше не читаем: это экономит CPU и память.
async function readCapped(body, max) {
  if (!body) return { bytes: new Uint8Array(0), truncated: false }
  const reader = body.getReader()
  const chunks = []
  let total = 0
  let truncated = false
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    total += value.length
    if (total >= max) {
      truncated = true
      await reader.cancel().catch(() => {})
      break
    }
  }
  const out = new Uint8Array(Math.min(total, max))
  let off = 0
  for (const c of chunks) {
    if (off >= out.length) break
    const part = c.subarray(0, Math.min(c.length, out.length - off))
    out.set(part, off)
    off += part.length
  }
  return { bytes: out, truncated }
}

function pickCharset(ct, bytes) {
  const fromHeader = /charset=["']?([\w-]+)/i.exec(ct)
  if (fromHeader) return fromHeader[1]
  const head = String.fromCharCode.apply(null, Array.from(bytes.subarray(0, 2048)))
  const meta = /charset=["']?([\w-]+)/i.exec(head)
  return meta ? meta[1] : 'utf-8'
}

function decodeBytes(bytes, charset) {
  try {
    return new TextDecoder(charset).decode(bytes)
  } catch {
    return new TextDecoder('utf-8').decode(bytes)
  }
}

function extractTitle(raw) {
  const m = raw.slice(0, 40000).match(/<title[^>]*>([\s\S]*?)<\/title>/i)
  return m ? clip(decodeEntities(stripTags(m[1])), 160) : ''
}

// Элементы, которые на часах не нужны: скрипты, стили, меню, шапка, подвал, реклама, куки.
const JUNK_SEL = [
  'script', 'style', 'noscript', 'template', 'svg', 'iframe', 'canvas', 'object', 'embed',
  'nav', 'header', 'footer', 'aside', 'form', 'button', 'select', 'textarea',
  '[role=navigation]', '[role=banner]', '[role=complementary]', '[role=dialog]', '[aria-hidden=true]',
  '[class*=cookie]', '[class*=advert]', '[class*=banner]', '[class*=promo]', '[id*=cookie]',
].join(',')

// Блочные элементы: вокруг них вставляем перенос строки.
const BLOCK_SEL = 'p,div,section,article,li,ul,ol,h1,h2,h3,h4,h5,h6,blockquote,pre,tr,table,br,dt,dd,figcaption'

// HTMLRewriter (встроен в Workers) выкидывает мусор потоково, без построения дерева.
// Потом обычной заменой убираем оставшиеся теги и декодируем сущности.
// Лимит CPU на бесплатном плане 10 мс. Проверить на реальных страницах через wrangler tail.
async function htmlToText(html) {
  const rewriter = new HTMLRewriter()
    .on(JUNK_SEL, { element(el) { el.remove() } })
    .on(BLOCK_SEL, {
      element(el) {
        if (el.removed) return
        el.before('\n')
        el.after('\n')
      },
    })
  const out = await rewriter
    .transform(new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } }))
    .text()
  return stripAndDecode(out)
}

function stripAndDecode(html) {
  const s = decodeEntities(html.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]*>/g, ''))
  const out = []
  for (const raw of s.split('\n')) {
    const line = raw.replace(/\s+/g, ' ').trim()
    if (line === '') {
      if (out.length && out[out.length - 1] !== '') out.push('')
    } else {
      out.push(line)
    }
  }
  return out.join('\n').trim()
}

// Текст делим на блоки по BLOCK_MAX символов, по абзацам. Длинный абзац режем по пробелу.
function toBlocks(text) {
  const blocks = []
  let cur = ''
  const push = (p) => {
    if (cur && cur.length + 1 + p.length > BLOCK_MAX) {
      blocks.push(cur)
      cur = p
    } else {
      cur = cur ? cur + '\n' + p : p
    }
  }
  for (const para of String(text || '').split('\n')) {
    let p = para.trim()
    if (p.length < 2) continue
    while (p.length > BLOCK_MAX) {
      let cut = p.lastIndexOf(' ', BLOCK_MAX)
      if (cut < BLOCK_MAX / 2) cut = BLOCK_MAX
      push(p.slice(0, cut).trim())
      p = p.slice(cut).trim()
    }
    push(p)
  }
  if (cur) blocks.push(cur)
  return blocks
}

function finishDoc({ title, url, source, text, truncated }) {
  const cut = text.length > MAX_TEXT_CHARS
  return {
    title: title || url,
    url,
    source,
    text: cut ? text.slice(0, MAX_TEXT_CHARS) : text,
    truncated: truncated || cut,
  }
}

// Википедия: готовый текст через API, без разбора HTML.
async function wikiExtract(lang, rawTitle) {
  const title = rawTitle.replace(/_/g, ' ')
  const api =
    `https://${lang}.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1` +
    `&redirects=1&format=json&utf8=1&titles=${encodeURIComponent(title)}`
  const res = await withTimeout(8000, (signal) =>
    fetch(api, { headers: { 'user-agent': WEB_UA }, signal })
  )
  if (!res.ok) throw new HttpError(502, 'wikipedia_http_' + res.status)
  const data = await res.json()
  const page = data.query && data.query.pages ? Object.values(data.query.pages)[0] : null
  if (!page || page.missing !== undefined || !page.extract) {
    throw new HttpError(404, 'article_not_found')
  }
  return finishDoc({
    title: page.title,
    url: wikiUrl(lang, page.title),
    source: 'wikipedia',
    text: page.extract,
    truncated: false,
  })
}

async function htmlExtract(u) {
  const got = await withTimeout(8000, async (signal) => {
    const r = await fetch(u.toString(), {
      headers: { 'user-agent': WEB_UA, accept: 'text/html,text/plain;q=0.9,*/*;q=0.1' },
      redirect: 'follow',
      signal,
    })
    if (!r.ok) throw new HttpError(502, 'http_' + r.status)
    const ct = (r.headers.get('content-type') || '').toLowerCase()
    if (!/text\/html|application\/xhtml|text\/plain/.test(ct)) throw new HttpError(415, 'not_text')
    const cap = await readCapped(r.body, MAX_HTML_BYTES)
    return { url: r.url || u.toString(), ct, bytes: cap.bytes, truncated: cap.truncated }
  })
  const raw = decodeBytes(got.bytes, pickCharset(got.ct, got.bytes))
  const isPlain = got.ct.includes('text/plain')
  const title = isPlain ? '' : extractTitle(raw)
  const text = isPlain ? raw : await htmlToText(raw)
  return finishDoc({ title, url: got.url, source: 'html', text, truncated: got.truncated })
}

// Документ по URL. Результат кэшируем на READ_CACHE_S, если доступен кэш Workers.
async function readPage(rawUrl) {
  const u = checkTarget(rawUrl)
  const cache = typeof caches !== 'undefined' && caches.default ? caches.default : null
  const key = new Request('https://cache.zepp-hub.example/read?u=' + encodeURIComponent(u.toString()))
  if (cache) {
    try {
      const hit = await cache.match(key)
      if (hit) return await hit.json()
    } catch {
      // кэш не обязателен, идём дальше
    }
  }
  const wiki = u.hostname.match(/^([a-z-]+)\.wikipedia\.org$/i)
  let doc
  try {
    doc =
      wiki && u.pathname.startsWith('/wiki/')
        ? await wikiExtract(wiki[1].toLowerCase(), decodeURIComponent(u.pathname.slice(6)))
        : await htmlExtract(u)
  } catch (e) {
    if (e instanceof HttpError) throw e
    if (e instanceof URIError) throw new HttpError(400, 'bad_url')
    throw e
  }
  if (cache) {
    try {
      await cache.put(
        key,
        new Response(JSON.stringify(doc), {
          headers: { 'content-type': 'application/json', 'cache-control': `max-age=${READ_CACHE_S}` },
        })
      )
    } catch {
      // без кэша просто медленнее
    }
  }
  return doc
}

// ---------- сводка: открытые источники ----------

// Таймаут 4 с на источник: часы ждут сводку не дольше ~12 с вместе с ИИ.
async function fetchWeather() {
  try {
    const data = await withTimeout(4000, async (signal) => {
      const res = await fetch(OPEN_METEO_URL, { signal, headers: { 'user-agent': WEB_UA } })
      if (!res.ok) throw new Error('HTTP ' + res.status)
      return res.json()
    })
    return weatherFromOpenMeteo(data)
  } catch {
    return null
  }
}

async function fetchRates() {
  try {
    const list = await withTimeout(4000, async (signal) => {
      const res = await fetch(NBU_URL, { signal, headers: { 'user-agent': WEB_UA } })
      if (!res.ok) throw new Error('HTTP ' + res.status)
      return res.json()
    })
    return ratesFromNbu(list)
  } catch {
    return null
  }
}

// ---------- маршруты ----------

export default {
  async fetch(req, env) {
    const url = new URL(req.url)

    // Open route: lets you check the deployment without a token.
    if (url.pathname === '/health' && req.method === 'GET') {
      return json({ ok: true, t: Date.now() })
    }

    if (!isAuthorized(req, env)) {
      return json({ ok: false, error: 'unauthorized' }, 401)
    }

    // Payload test: returns a string of the requested size (1..64 KB).
    if (url.pathname === '/echo' && req.method === 'GET') {
      const n = Math.min(Math.max(parseInt(url.searchParams.get('size') || '1024', 10) || 1024, 1), MAX_ECHO)
      return json({ ok: true, data: 'x'.repeat(n) })
    }

    // Speech-to-text. Body: { "audio": "<base64>" }
    if (url.pathname === '/stt' && req.method === 'POST') {
      if (!env.AI) return json({ ok: false, error: 'AI binding missing' }, 500)
      const body = await readJson(req)
      if (!body || typeof body.audio !== 'string') {
        return json({ ok: false, error: 'expected { audio: base64 }' }, 400)
      }
      if (body.audio.length > MAX_AUDIO_B64) {
        return json({ ok: false, error: 'audio too large' }, 413)
      }
      // Кадры рекордера Zepp (длина + флаги + Opus) оборачиваем в Ogg/Opus; готовый Ogg пропускаем как есть.
      let audio = body.audio
      try {
        const raw = fromBase64(body.audio)
        if (!isOgg(raw)) {
          const packets = parseZeppFrames(raw)
          if (packets.length) audio = toBase64(zeppFramesToOgg(packets))
        }
      } catch (e) {
        return json({ ok: false, error: 'bad_audio', detail: errorText(e) }, 400)
      }
      let out
      try {
        out = await env.AI.run(WHISPER_MODEL, { audio })
      } catch (e) {
        return json({ ok: false, error: 'stt_failed', detail: errorText(e) }, 502)
      }
      return json({ ok: true, text: out && out.text !== undefined ? out.text : out })
    }

    // Статус цепочки. /ai/providers — только конфиг. /ai/providers?check=1 — живая проверка.
    if (url.pathname === '/ai/providers' && req.method === 'GET') {
      const probe = url.searchParams.get('check') === '1'
      const providers = await providerStatus(env, probe)
      return json({
        ok: true,
        order: PROVIDERS.map((p) => p.id),
        probe,
        configuredCount: providers.filter((p) => p.configured).length,
        providers,
      })
    }

    // AI chat. Body: { "message": "...", "history": [{ "role": "user"|"assistant", "content": "..." }] }
    // history = предыдущие реплики, без текущего message.
    if (url.pathname === '/ai/chat' && req.method === 'POST') {
      const body = await readJson(req)
      if (!body || typeof body.message !== 'string' || body.message.trim() === '') {
        return json({ ok: false, error: 'expected { message, history? }' }, 400)
      }
      const messages = [
        ...cleanHistory(body.history),
        { role: 'user', content: body.message.slice(0, MAX_MSG) },
      ]
      let system
      if (body.system !== undefined) {
        if (typeof body.system !== 'string' || body.system.length > 1500) {
          return json({ ok: false, error: 'bad system' }, 400)
        }
        system = body.system
      }
      return aiChat(env, messages, system)
    }

    // Поиск. GET /web/search?q=... -> { ok, provider, results: [{title, url, snippet}], attempts }
    if (url.pathname === '/web/search' && req.method === 'GET') {
      const q = (url.searchParams.get('q') || '').trim().slice(0, MAX_QUERY)
      if (!q) return json({ ok: false, error: 'expected q' }, 400)
      const out = await webSearch(env, q)
      if (!out.provider) return json({ ok: false, error: 'search_failed', attempts: out.attempts }, 502)
      return json({ ok: true, query: q, ...out })
    }

    // Чтение страницы. GET /web/read?url=...&from=0
    // -> { ok, title, url, source, from, total, next, truncated, blocks: [...] }
    // next = число для следующего запроса или null, если страница закончилась.
    if (url.pathname === '/web/read' && req.method === 'GET') {
      const target = url.searchParams.get('url') || ''
      const from = Math.max(0, parseInt(url.searchParams.get('from') || '0', 10) || 0)
      if (!target || target.length > 2000) return json({ ok: false, error: 'bad_url' }, 400)
      try {
        const doc = await readPage(target)
        const blocks = toBlocks(doc.text)
        const total = Math.min(blocks.length, MAX_BLOCKS)
        const page = blocks.slice(from, Math.min(from + BLOCKS_PER_PAGE, total))
        const next = from + BLOCKS_PER_PAGE < total ? from + BLOCKS_PER_PAGE : null
        return json({
          ok: true,
          title: doc.title,
          url: doc.url,
          source: doc.source,
          from,
          total,
          next,
          truncated: doc.truncated || blocks.length > MAX_BLOCKS,
          blocks: page,
        })
      } catch (e) {
        if (e instanceof HttpError) return json({ ok: false, error: e.code }, e.status)
        return json({ ok: false, error: 'fetch_failed', detail: errorText(e) }, 502)
      }
    }

    // Утренняя сводка: погода в Одессе и курс НБУ без ключей; ИИ сжимает в строки для часов.
    if (url.pathname === '/digest' && req.method === 'GET') {
      const [weather, rates] = await Promise.all([fetchWeather(), fetchRates()])
      let lines = null
      let source = 'plain'
      if (weather || rates) {
        const ai = await aiReply(env, [{ role: 'user', content: factsText(weather, rates) }], {
          system: DIGEST_SYSTEM,
          budgetMs: 11000,
          perMs: 8000,
          order: DIGEST_ORDER,
        })
        if (ai.ok) {
          lines = parseAiLines(ai.reply)
          if (lines) source = 'ai'
        }
      }
      if (!lines) lines = plainLines(weather, rates)
      return json({ ok: true, source, lines, weather, rates, asOf: new Date().toISOString() })
    }

    return json({ ok: false, error: 'not found' }, 404)
  },
}
