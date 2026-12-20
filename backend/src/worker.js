// Zepp Hub cloud endpoint (Cloudflare Worker, free plan).
// Stage 0: health, echo (payload tests), Whisper speech-to-text.
// Stage 1: AI chat through a chain of 4 OpenAI-compatible providers, with automatic fallback.
// Telegram is NOT here: it runs on the phone (see backend/telegram_bridge.py).
//
// Secrets (never in git, never in chat; set by .github/workflows/deploy-worker.yml):
//   TOKEN               -> Bearer token used by the phone (all routes except /health)
//   NVIDIA_API_KEY      -> provider 1
//   ORCAROUTER_API_KEY  -> provider 2
//   TOKENHARBOR_API_KEY -> provider 3
//   BAZAARLINK_API_KEY  -> provider 4
// Plain variables (wrangler.toml [vars]): base URL and model of each provider.
// Binding:
//   AI -> Workers AI, declared in wrangler.toml as [ai] binding = "AI"

// ⚠ Unverified on device: exact model id and input format for Whisper on Workers AI.
// Stage-0 check E6 decides whether OPUS (base64) is accepted or WAV is needed.
const WHISPER_MODEL = '@cf/openai/whisper-large-v3-turbo'
const MAX_ECHO = 65536
const MAX_AUDIO_B64 = 2_000_000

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
const PER_PROVIDER_MS = 12000 // таймаут одного провайдера
const CHAIN_BUDGET_MS = 25000 // общий бюджет на всю цепочку, чтобы часы не ждали вечно
const PROBE_MS = 10000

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
    .trim()
}

// Текст ошибки для клиента: только тип и код, без тела ответа провайдера и ключей.
function errorText(e) {
  if (e && e.name === 'AbortError') return 'таймаут'
  return (e && e.message) || 'ошибка'
}

function safeHost(baseUrl) {
  try {
    return new URL(baseUrl).host
  } catch {
    return 'адрес некорректен'
  }
}

// Один вызов одного провайдера. Бросает ошибку, если ответа нет или он пустой.
async function callChat(cfg, messages, { timeoutMs, maxTokens }) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(cfg.baseUrl + '/chat/completions', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${cfg.apiKey}`,
      },
      body: JSON.stringify({
        model: cfg.model,
        messages: [{ role: 'system', content: AI_SYSTEM }, ...messages],
        max_tokens: maxTokens,
        temperature: 0.7,
        stream: false,
      }),
      signal: controller.signal,
    })
    if (!res.ok) throw new Error('HTTP ' + res.status)
    const data = await res.json()
    const raw = data && data.choices && data.choices[0] && data.choices[0].message
      ? data.choices[0].message.content
      : ''
    const text = cleanReply(raw)
    if (!text) throw new Error('пустой ответ')
    return text
  } finally {
    clearTimeout(timer)
  }
}

// Идём по цепочке. Ошибка любого провайдера (HTTP, таймаут, пустой ответ) = переход к следующему.
async function aiChat(env, messages) {
  const list = PROVIDERS.map((p) => providerConfig(env, p)).filter(Boolean)
  if (list.length === 0) {
    return json({ ok: false, error: 'no AI provider key is set' }, 500)
  }
  const started = Date.now()
  const attempts = []
  for (const cfg of list) {
    const left = CHAIN_BUDGET_MS - (Date.now() - started)
    if (left < 2000) {
      attempts.push({ provider: cfg.id, error: 'пропущен: вышел общий бюджет времени' })
      continue
    }
    const t0 = Date.now()
    try {
      const reply = await callChat(cfg, messages, {
        timeoutMs: Math.min(PER_PROVIDER_MS, left),
        maxTokens: MAX_TOKENS,
      })
      return json({ ok: true, reply, provider: cfg.id, tried: attempts.length + 1 })
    } catch (e) {
      attempts.push({ provider: cfg.id, error: errorText(e), ms: Date.now() - t0 })
    }
  }
  return json({ ok: false, error: 'all providers failed', attempts }, 502)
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
      const out = await env.AI.run(WHISPER_MODEL, { audio: body.audio })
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
      return aiChat(env, messages)
    }

    return json({ ok: false, error: 'not found' }, 404)
  },
}
