// Zepp Hub cloud endpoint (Cloudflare Worker, free plan).
// Stage 0: health, echo (payload tests), Whisper speech-to-text, AI stub.
// Telegram webhook comes in Stage 3 (see docs/ARCHITECTURE.md).
//
// Secrets (never in git):
//   TOKEN  -> `npx wrangler secret put TOKEN`   (Bearer token used by the phone)
// Binding:
//   AI     -> Workers AI, declared in wrangler.toml as [ai] binding = "AI"

// ⚠ Unverified: exact model id and input format for Whisper on Workers AI.
// Stage-0 check E6 decides whether OPUS (base64) is accepted or WAV is needed.
const WHISPER_MODEL = '@cf/openai/whisper-large-v3-turbo'
const MAX_ECHO = 65536
const MAX_AUDIO_B64 = 2_000_000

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

    // AI chat stub. Stage 1 replaces this with a real provider call.
    if (url.pathname === '/ai/chat' && req.method === 'POST') {
      const body = await readJson(req)
      if (!body || typeof body.message !== 'string') {
        return json({ ok: false, error: 'expected { message }' }, 400)
      }
      return json({ ok: true, reply: 'stub: ' + body.message.slice(0, 200) })
    }

    return json({ ok: false, error: 'not found' }, 404)
  },
}
