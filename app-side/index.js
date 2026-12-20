import { BaseSideService } from '@zeppos/zml/base-side'

// Side Service runs on the iPhone-equivalent phone (here: iQOO, inside the Zepp App).
// It is the only place with internet access, so every Worker call goes through here.
const MAX_ECHO = 65536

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

async function workerGet(path) {
  const base = readSetting('workerUrl')
  const token = readSetting('workerToken')
  if (!base || !token) {
    throw new Error('Не заданы Worker URL и токен (настройки Zepp App)')
  }
  const res = await fetch({
    url: String(base).replace(/\/+$/, '') + path,
    method: 'GET',
    headers: { Authorization: 'Bearer ' + token },
  })
  // Some phone models return res.body as a string, others as an object.
  return typeof res.body === 'string' ? JSON.parse(res.body) : res.body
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
      res('unknown method: ' + method)
    },
    onCall() {},
    onDestroy() {},
  })
)
