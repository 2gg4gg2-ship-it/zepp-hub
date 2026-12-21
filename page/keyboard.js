import {
  createWidget,
  widget,
  align,
  text_style,
  prop,
  keyboard,
  inputType,
} from '@zos/ui'
import { back } from '@zos/router'
import { COLOR } from '../lib/theme.js'

// Test E2: keyboard API from @zos/ui (documented object `keyboard`).
//
// Documented: switchInputType, sendFnKey, checkVoiceInputAvailable,
//             getTextContext, getBuffer, clearBuffer, clearInput.
// NOT documented: how a spoken (VOICE) result is delivered to the app.
//                 No callback or event is described, so this page never
//                 assumes one. The result is read on demand with the
//                 "Прочитать" button (getTextContext + getBuffer).
//
// Screen:
//   status  -> E2c: checkVoiceInputAvailable() shown on open
//   CHAR / VOICE -> open the system keyboard in that mode (E2a / E2b)
//   Прочитать -> show getTextContext() and getBuffer() (E2b)
//   Очистить  -> clearBuffer() + clearInput()
//   ENTER     -> sendFnKey(keyboard.ENTER)

let statusW = null
let outW = null

function errText(e) {
  return e && e.message ? e.message : String(e)
}

function setOut(text) {
  if (outW) outW.setProperty(prop.TEXT, text)
}

// Runs fn, returns { ok, value } or { ok: false, error }. Errors go to the screen.
function attempt(fn) {
  try {
    return { ok: true, value: fn() }
  } catch (e) {
    return { ok: false, error: errText(e) }
  }
}

function voiceStatusText() {
  const r = attempt(() => keyboard.checkVoiceInputAvailable())
  if (!r.ok) return 'E2c ERR: ' + r.error
  return 'E2c checkVoiceInputAvailable() = ' + String(r.value)
}

function openMode(type, label) {
  const r = attempt(() => keyboard.switchInputType(type))
  setOut(r.ok ? label + ': открыт. Введите или скажите, затем нажмите «Прочитать».' : label + ' ERR: ' + r.error)
}

function readField() {
  const t = attempt(() => keyboard.getTextContext())
  const b = attempt(() => keyboard.getBuffer())
  setOut(
    'getTextContext: ' + (t.ok ? '«' + t.value + '»' : 'ERR ' + t.error) + '\n' +
      'getBuffer: ' + (b.ok ? '«' + b.value + '»' : 'ERR ' + b.error)
  )
}

function clearAll() {
  const r = attempt(() => {
    keyboard.clearBuffer()
    keyboard.clearInput()
  })
  setOut(r.ok ? 'Буфер и поле очищены' : 'Очистка ERR: ' + r.error)
}

function pressEnter() {
  const r = attempt(() => keyboard.sendFnKey(keyboard.ENTER))
  setOut(r.ok ? 'ENTER отправлен' : 'ENTER ERR: ' + r.error)
}

Page({
  build() {
    createWidget(widget.TEXT, {
      x: 0,
      y: 50,
      w: 480,
      h: 40,
      text: 'Ввод (E2)',
      text_size: 28,
      color: COLOR.text,
      align_h: align.CENTER_H,
      align_v: align.CENTER_V,
    })

    statusW = createWidget(widget.TEXT, {
      x: 70,
      y: 95,
      w: 340,
      h: 56,
      text: voiceStatusText(),
      text_size: 20,
      color: COLOR.text,
      text_style: text_style.WRAP,
      align_h: align.CENTER_H,
      align_v: align.CENTER_V,
    })

    const btn = (x, y, text, onTap) =>
      createWidget(widget.BUTTON, {
        x,
        y,
        w: 170,
        h: 50,
        radius: 25,
        text,
        text_size: 22,
        color: COLOR.text,
        normal_color: COLOR.surfaceAlt,
        press_color: COLOR.surface,
        click_func: onTap,
      })

    btn(60, 160, 'CHAR', () => openMode(inputType.CHAR, 'CHAR'))
    btn(250, 160, 'VOICE', () => openMode(inputType.VOICE, 'VOICE'))
    btn(60, 220, 'Прочитать', () => readField())
    btn(250, 220, 'Очистить', () => clearAll())
    btn(60, 280, 'ENTER', () => pressEnter())
    btn(250, 280, 'Назад', () => back())

    outW = createWidget(widget.TEXT, {
      x: 70,
      y: 335,
      w: 340,
      h: 70,
      text: 'Откройте CHAR или VOICE, введите текст, затем «Прочитать»',
      text_size: 20,
      color: COLOR.text,
      text_style: text_style.WRAP,
      align_h: align.CENTER_H,
      align_v: align.CENTER_V,
    })
  },
  onDestroy() {},
})
