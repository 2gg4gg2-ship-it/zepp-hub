import { BasePage } from '@zeppos/zml/base-page'
import { createWidget, widget, align, text_style, prop } from '@zos/ui'
import { back } from '@zos/router'
import { COLOR } from '../lib/theme.js'

// Test E5 (+ part of E8): ZML round trip watch -> phone Side Service -> Cloudflare Worker.
// Measures time and size of each reply. Pass: 10 of 10 requests succeed, ≤ 2 s each.
const logLines = []
let logW = null

function errText(e) {
  return typeof e === 'string' ? e : (e && e.message) || JSON.stringify(e)
}

function log(line) {
  logLines.push(line)
  while (logLines.length > 4) logLines.shift()
  if (logW) logW.setProperty(prop.TEXT, logLines.join('\n'))
}

function call(page, label, method, params) {
  const t0 = Date.now()
  log(label + ': запрос…')
  page
    .request({ method, params })
    .then((res) => {
      const ms = Date.now() - t0
      const bytes = JSON.stringify(res).length
      log(label + ': ' + ms + ' мс, ~' + bytes + ' Б')
    })
    .catch((err) => log(label + ' ERR: ' + errText(err)))
}

function button(x, y, text, onTap) {
  createWidget(widget.BUTTON, {
    x,
    y,
    w: 160,
    h: 50,
    radius: 25,
    text,
    text_size: 22,
    color: COLOR.text,
    normal_color: COLOR.surfaceAlt,
    press_color: COLOR.surface,
    click_func: onTap,
  })
}

Page(
  BasePage({
    build() {
      const page = this

      button(80, 100, 'PING', () => call(page, 'PING', 'PING', {}))
      button(240, 100, 'Worker ping', () => call(page, 'WORKER', 'WORKER_HEALTH', {}))
      button(80, 160, 'ECHO 16К', () => call(page, 'ECHO16', 'ECHO', { size: 16384 }))
      button(240, 160, 'Worker 16К', () => call(page, 'WECHO16', 'WORKER_ECHO', { size: 16384 }))
      button(80, 220, 'Worker 64К', () => call(page, 'WECHO64', 'WORKER_ECHO', { size: 65536 }))
      button(240, 220, 'Назад', () => back())

      logW = createWidget(widget.TEXT, {
        x: 80,
        y: 280,
        w: 320,
        h: 130,
        text: 'Лог: пусто',
        text_size: 22,
        color: COLOR.text,
        text_style: text_style.WRAP,
        align_h: align.CENTER_H,
        align_v: align.CENTER_V,
      })
    },
    onDestroy() {},
  })
)
