// Клавиатура поверх экрана: поле ввода, сетка клавиш RU / UK / EN, знаки, Shift и голос.
// Раскладка и состояние — в lib/kbd.js (проверяются в Node). Здесь только виджеты.
//
// Использование на странице (внутри build()):
//   const kb = createKeyboard({ onSubmit, onCancel })
//   kb.open({ lang: 'en', draft: 'https://' })   показать
//   kb.close()                                   спрятать
// Пустое поле + «крестик» — закрыть через onCancel. С текстом «галочка» — onSubmit(текст).
//
// Не проверено на часах: prop.MORE для перемещения клавиш (тест E-UI), prop.VISIBLE (E-UI),
// вывод букв шрифтом Zepp OS (тест E1). Превью буквы — по нажатию (click), не по касанию: BUTTON не отдаёт touch-down (E-UI).
import { createWidget, widget, align, text_style, prop } from '@zos/ui'
import { COLOR, TYPE, RADIUS } from './theme.js'
import { newKbd, layoutFor, press, typeText, inputText, normLang, nextLang, MAX_DRAFT, POOL, INPUT } from './kbd.js'
import { haptic, iconSrc } from './components.js'
import { startVoice, takeVoiceText } from './voice.js'
import { setVisible, setText, errText } from './ui.js'

// Превью буквы не выше y = 150: поле ввода занимает y 100..148 и не должно закрываться.
const PREVIEW_MIN_Y = 150

const TONE = {
  key: { bg: COLOR.surface, fg: COLOR.text },
  ctrl: { bg: COLOR.surfaceAlt, fg: COLOR.text },
  on: { bg: COLOR.text, fg: COLOR.bg },
  send: { bg: COLOR.success, fg: COLOR.bg },
  rec: { bg: COLOR.error, fg: COLOR.bg },
}

export function createKeyboard({ onSubmit, onCancel } = {}) {
  const K = newKbd('ru')
  let isOpen = false
  let slots = new Array(POOL).fill(null)

  const field = createWidget(widget.FILL_RECT, {
    x: INPUT.x,
    y: INPUT.y,
    w: INPUT.w,
    h: INPUT.h,
    radius: RADIUS.input,
    color: COLOR.surface,
  })
  const fieldText = createWidget(widget.TEXT, {
    x: INPUT.x,
    y: INPUT.y,
    w: INPUT.w,
    h: INPUT.h,
    text: '',
    text_size: TYPE.body,
    color: COLOR.text,
    text_style: text_style.WRAP,
    align_h: align.CENTER_H,
    align_v: align.CENTER_V,
  })

  // Пул виджетов. Каждый слот перемещается и перекрашивается под текущее состояние (см. render).
  const pool = []
  for (let i = 0; i < POOL; i++) {
    pool.push(
      createWidget(widget.BUTTON, {
        x: 0,
        y: 0,
        w: 56,
        h: 56,
        radius: RADIUS.key,
        text: '',
        text_size: TYPE.body,
        color: COLOR.text,
        normal_color: COLOR.surface,
        press_color: COLOR.surfaceAlt,
        click_func: () => tap(i),
      })
    )
  }

  // Превью буквы над клавишей. Создано после пула, поэтому рисуется поверх клавиш.
  const preview = createWidget(widget.FILL_RECT, { x: 0, y: 0, w: 56, h: 52, radius: RADIUS.key, color: COLOR.surfaceAlt })
  const previewText = createWidget(widget.TEXT, {
    x: 0,
    y: 0,
    w: 56,
    h: 52,
    text: '',
    text_size: TYPE.heading,
    color: COLOR.text,
    align_h: align.CENTER_H,
    align_v: align.CENTER_V,
  })
  // Иконки клавиш без подписи (стереть, отправить, закрыть): PNG поверх BUTTON, по одной на вид.
  // Отправка — чёрная иконка на зелёной клавише, остальные белые.
  const overlays = {
    backspace: createWidget(widget.IMG, { x: 0, y: 0, w: 28, h: 28, src: iconSrc('backspace', 28, 'w'), auto_scale: true }),
    check: createWidget(widget.IMG, { x: 0, y: 0, w: 28, h: 28, src: iconSrc('check', 28, 'k'), auto_scale: true }),
    close: createWidget(widget.IMG, { x: 0, y: 0, w: 28, h: 28, src: iconSrc('close', 28, 'w'), auto_scale: true }),
  }
  function hideOverlays() {
    Object.values(overlays).forEach((o) => setVisible(o, false))
  }
  function showOverlay(s) {
    const o = overlays[s.icon]
    if (!o) return
    try {
      o.setProperty(prop.MORE, { x: s.x + (s.w - 28) / 2, y: s.y + (s.h - 28) / 2 })
    } catch (e) {
      console.log('[kbd] icon: ' + errText(e))
    }
    setVisible(o, true)
  }
  let previewTimer = null
  function hidePreview() {
    setVisible(preview, false)
    setVisible(previewText, false)
  }
  // setTimeout и prop.MORE для FILL_RECT/TEXT не проверены на часах (E-UI).
  function showPreview(s) {
    const x = Math.min(Math.max(s.x + s.w / 2 - 28, 40), 480 - 40 - 56)
    const y = Math.max(PREVIEW_MIN_Y, s.y - 56)
    ;[preview, previewText].forEach((w) => {
      try {
        w.setProperty(prop.MORE, { x, y })
      } catch (e) {
        console.log('[kbd] preview: ' + errText(e))
      }
    })
    setText(previewText, s.label)
    setVisible(preview, true)
    setVisible(previewText, true)
    clearTimeout(previewTimer)
    previewTimer = setTimeout(hidePreview, 150)
  }
  hidePreview()

  // Перемещает и перекрашивает один слот через prop.MORE (тест E-UI).
  function moveKey(w, s) {
    const T = TONE[s.tone] || TONE.key
    try {
      w.setProperty(prop.MORE, {
        x: s.x,
        y: s.y,
        w: s.w,
        h: s.h,
        radius: Math.min(RADIUS.key, Math.floor(s.h / 2)),
        text_size: s.size,
        color: T.fg,
        normal_color: T.bg,
      })
    } catch (e) {
      console.log('[kbd] MORE: ' + errText(e))
    }
  }

  // Перерисовка всех слотов. Пока клавиатура закрыта, ничего не показываем (см. close).
  function render() {
    if (!isOpen) return
    slots = layoutFor(K)
    hideOverlays()
    pool.forEach((w, i) => {
      const s = slots[i]
      if (!s) {
        setVisible(w, false)
        return
      }
      moveKey(w, s)
      setText(w, s.label)
      setVisible(w, true)
      if (s.icon) showOverlay(s)
    })
    setText(fieldText, inputText(K.draft))
  }

  function tap(i) {
    const s = slots[i]
    if (!s) return
    haptic()
    if (s.action.t === 'char') showPreview(s)
    const event = press(K, s.action)
    if (event === 'send') {
      const text = K.draft.trim()
      if (text) {
        if (onSubmit) onSubmit(text)
      } else {
        close()
        if (onCancel) onCancel()
        return
      }
    } else if (event === 'voice-start') {
      K.voice = startVoice() ? 'listening' : 'idle'
    } else if (event === 'voice-read') {
      const got = takeVoiceText()
      if (got) typeText(K, got)
      K.voice = 'idle'
    }
    render()
  }

  function openKbd(opts = {}) {
    if (opts.lang) K.lang = normLang(opts.lang)
    if (opts.draft !== undefined) K.draft = String(opts.draft).slice(0, MAX_DRAFT)
    K.mode = 'letters'
    K.shift = false
    isOpen = true
    setVisible(field, true)
    setVisible(fieldText, true)
    render()
  }

  function close() {
    isOpen = false
    if (K.voice === 'listening') takeVoiceText() // незавершённый голосовой ввод сбрасываем
    K.voice = 'idle'
    setVisible(field, false)
    setVisible(fieldText, false)
    pool.forEach((w) => setVisible(w, false))
    hideOverlays()
  }

  // Новый экран клавиатуры стартует скрытым.
  close()

  return {
    open: openKbd,
    close,
    isOpen: () => isOpen,
    getDraft: () => K.draft,
    setDraft(t) {
      K.draft = String(t || '').slice(0, MAX_DRAFT)
      render()
    },
    clear() {
      K.draft = ''
    },
    destroy() {
      clearTimeout(previewTimer)
      close()
    },
    lang: () => K.lang,
    nextLang: () => nextLang(K.lang),
  }
}
