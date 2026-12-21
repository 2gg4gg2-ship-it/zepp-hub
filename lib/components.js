// Компоненты экранов: фон, строка статуса, кнопки-таблетки, пузыри, карточки кружков, плитки.
// Все размеры и цвета берутся из lib/theme.js.
// ⚠ Не проверено на часах: отклик вибрации (E-VIB), align.LEFT/RIGHT, Time/Battery из @zos/sensor (E-UI),
// setInterval на странице (E-UI), касание BUTTON под текстом (E-UI). Пулы меняют геометрию через prop.MORE (E-UI).
import { createWidget, widget, align, text_style } from '@zos/ui'
import { Vibrator, VIBRATOR_SCENE_SHORT_LIGHT } from '@zos/sensor'
// Пространство имён: если в сборке нет нужного имени, страница не падает на этапе сборки, а логирует ошибку.
import * as sensor from '@zos/sensor'
import { COLOR, TYPE, RADIUS, TAP_MIN, SCREEN, ringAngles } from './theme.js'
import { BUBBLE } from './bubble.js'
import { fitLines } from './text.js'
import { patch, setVisible, setText, errText } from './ui.js'

let vibrator = null

// Короткая вибрация на нажатие. По документации: new Vibrator(), setMode(сцена), start().
export function haptic() {
  try {
    if (!vibrator) vibrator = new Vibrator()
    vibrator.setMode(VIBRATOR_SCENE_SHORT_LIGHT)
    vibrator.start()
  } catch (e) {
    console.log('[haptic] ' + errText(e))
  }
}

// Чёрный фон на весь круг.
export function background() {
  return createWidget(widget.FILL_RECT, { x: 0, y: 0, w: SCREEN.W, h: SCREEN.H, color: COLOR.bg })
}

const pad = (n) => (n < 10 ? '0' + n : String(n))

// Строка статуса: время и заряд батареи мелко вверху круга. Обновляется раз в 30 с.
// Источник: @zos/sensor (классы Time и Battery, по документации Zepp OS). ⚠ Проверить на часах (E-UI).
// При ошибке показываем прочерки и пишем причину в лог, экран не падает.
export function statusBar() {
  const w = createWidget(widget.TEXT, {
    x: 0,
    y: 36,
    w: SCREEN.W,
    h: 24,
    text: '',
    text_size: TYPE.caption,
    color: COLOR.textDim,
    align_h: align.CENTER_H,
    align_v: align.CENTER_V,
  })
  function refresh() {
    let clock = '--:--'
    let battery = '--'
    try {
      const t = new sensor.Time()
      clock = pad(t.getHours()) + ':' + pad(t.getMinutes())
    } catch (e) {
      console.log('[status] time: ' + errText(e))
    }
    try {
      const b = new sensor.Battery()
      battery = String(b.getCurrent())
    } catch (e) {
      console.log('[status] battery: ' + errText(e))
    }
    setText(w, clock + '  ·  ' + battery + '%')
  }
  refresh()
  let timer = null
  try {
    timer = setInterval(refresh, 30000)
  } catch (e) {
    console.log('[status] interval: ' + errText(e))
  }
  return {
    refresh,
    stop() {
      if (timer) clearInterval(timer)
      timer = null
    },
  }
}

// Заголовок экрана по центру, под строкой статуса.
export function title(text, y = 58) {
  return createWidget(widget.TEXT, {
    x: 120,
    y,
    w: 240,
    h: 32,
    text,
    text_size: TYPE.heading,
    color: COLOR.text,
    align_h: align.CENTER_H,
    align_v: align.CENTER_V,
  })
}

// Текст поверх фона или карточки.
export function label({ x, y, w, h, text, size = TYPE.body, color = COLOR.text, alignH = align.CENTER_H }) {
  return createWidget(widget.TEXT, {
    x,
    y,
    w,
    h,
    text,
    text_size: size,
    color,
    text_style: text_style.WRAP,
    align_h: alignH,
    align_v: align.CENTER_V,
  })
}

// Кнопка-таблетка. accent — заливка для основного действия (текст чёрный), без него — карточная поверхность.
export function pill({ x, y, w, h = TAP_MIN, text, size = TYPE.body, accent = null, onTap }) {
  return createWidget(widget.BUTTON, {
    x,
    y,
    w,
    h,
    radius: Math.min(RADIUS.pill, Math.floor(h / 2)),
    text,
    text_size: size,
    color: accent ? COLOR.ink : COLOR.text,
    normal_color: accent || COLOR.surface,
    press_color: COLOR.surfaceAlt,
    click_func: () => {
      haptic()
      if (onTap) onTap()
    },
  })
}

// Пузырь: кнопка-подложка (нажатие выбирает сообщение) и текст поверх. Пул переиспользуется.
// ⚠ Текст поверх BUTTON может перехватывать касание (E-UI).
export function bubbleSlot() {
  const slot = { onTap: null }
  slot.bg = createWidget(widget.BUTTON, {
    x: 0,
    y: 0,
    w: 1,
    h: 1,
    radius: RADIUS.bubble,
    text: '',
    normal_color: COLOR.surface,
    press_color: COLOR.surfaceAlt,
    click_func: () => {
      haptic()
      if (slot.onTap) slot.onTap()
    },
  })
  slot.tx = createWidget(widget.TEXT, {
    x: 0,
    y: 0,
    w: 1,
    h: 1,
    text: '',
    text_size: TYPE.body,
    color: COLOR.text,
    text_style: text_style.WRAP,
    align_h: align.LEFT,
    align_v: align.CENTER_V,
  })
  slot.tm = createWidget(widget.TEXT, {
    x: 0,
    y: 0,
    w: 1,
    h: 1,
    text: '',
    text_size: TYPE.caption,
    color: COLOR.textDim,
    align_h: align.LEFT,
    align_v: align.CENTER_V,
  })
  hideBubble(slot)
  return slot
}

// Показывает пузырь в прямоугольнике rect = { x, y, w, h }. h включает подпись времени, если time задан.
export function showBubble(slot, rect, { mine = false, lines = [''], time = '', accent = COLOR.ai, textOn = COLOR.ink, onTap = null }) {
  const bodyH = time ? rect.h - BUBBLE.timeH : rect.h
  slot.onTap = onTap
  patch(slot.bg, { x: rect.x, y: rect.y, w: rect.w, h: bodyH, normal_color: mine ? accent : COLOR.surface })
  patch(slot.tx, {
    x: rect.x + BUBBLE.padX,
    y: rect.y + BUBBLE.padY,
    w: rect.w - 2 * BUBBLE.padX,
    h: bodyH - 2 * BUBBLE.padY,
    color: mine ? textOn : COLOR.text,
  })
  setText(slot.tx, lines.join('\n'))
  patch(slot.tm, {
    x: mine ? rect.x + rect.w - 120 : rect.x,
    y: rect.y + bodyH,
    w: 120,
    h: BUBBLE.timeH,
    align_h: mine ? align.RIGHT : align.LEFT,
  })
  setText(slot.tm, time)
  setVisible(slot.bg, true)
  setVisible(slot.tx, true)
  setVisible(slot.tm, Boolean(time))
}

export function hideBubble(slot) {
  setVisible(slot.bg, false)
  setVisible(slot.tx, false)
  setVisible(slot.tm, false)
}

// Карточка кружка или голосового: круглая плашка с кольцом прогресса по контуру, кнопкой ▶ в центре
// и текстом справа (длительность и расшифровка). Высота тела 120, под ней подпись времени.
const CARD_BODY_H = 112
const RING = { r: 46, lw: 3 } // кольцо тонкое, 3 px
const PLAY = 56

export function cardSlot() {
  const slot = { onPlay: null }
  slot.bg = createWidget(widget.FILL_RECT, { x: 0, y: 0, w: 1, h: 1, radius: RADIUS.card, color: COLOR.surface })
  slot.inner = createWidget(widget.FILL_RECT, { x: 0, y: 0, w: 1, h: 1, radius: RING.r - 2, color: COLOR.cardDim })
  slot.track = createWidget(widget.ARC, { x: 0, y: 0, w: 1, h: 1, radius: RING.r, line_width: RING.lw, color: COLOR.surfaceAlt, ...ringAngles(1) })
  slot.fill = createWidget(widget.ARC, { x: 0, y: 0, w: 1, h: 1, radius: RING.r, line_width: RING.lw, color: COLOR.telegram, ...ringAngles(0) })
  slot.play = createWidget(widget.BUTTON, {
    x: 0,
    y: 0,
    w: PLAY,
    h: PLAY,
    radius: PLAY / 2,
    text: '▶',
    text_size: TYPE.heading,
    color: COLOR.text,
    normal_color: COLOR.surfaceAlt,
    press_color: COLOR.surface,
    click_func: () => {
      haptic()
      if (slot.onPlay) slot.onPlay()
    },
  })
  slot.dur = createWidget(widget.TEXT, { x: 0, y: 0, w: 1, h: 1, text: '', text_size: TYPE.body, color: COLOR.text, align_h: align.LEFT, align_v: align.CENTER_V })
  slot.cap = createWidget(widget.TEXT, {
    x: 0,
    y: 0,
    w: 1,
    h: 1,
    text: '',
    text_size: TYPE.caption,
    color: COLOR.textDim,
    text_style: text_style.WRAP,
    align_h: align.LEFT,
    align_v: align.TOP,
  })
  slot.tm = createWidget(widget.TEXT, { x: 0, y: 0, w: 1, h: 1, text: '', text_size: TYPE.caption, color: COLOR.textDim, align_h: align.LEFT, align_v: align.CENTER_V })
  hideCard(slot)
  return slot
}

// rect.h = CARD_BODY_H + подпись времени (BUBBLE.timeH). mine — кольцо справа, иначе слева.
// progress 0..1: дуга прогресса; без воспроизведения всегда 0 (дуги не видно).
export function showCard(slot, rect, { mine = false, duration = '', caption = '', time = '', progress = 0, onPlay = null }) {
  slot.onPlay = onPlay
  const cx = mine ? rect.x + rect.w - 58 : rect.x + 58
  const cy = rect.y + 56
  const box = { x: cx - RING.r, y: cy - RING.r, w: 2 * RING.r, h: 2 * RING.r }
  const tx = mine ? rect.x + 10 : rect.x + 124
  const tw = rect.w - 134
  patch(slot.bg, { x: rect.x, y: rect.y, w: rect.w, h: CARD_BODY_H })
  patch(slot.inner, { x: cx - (RING.r - 2), y: cy - (RING.r - 2), w: 2 * (RING.r - 2), h: 2 * (RING.r - 2), radius: RING.r - 2 })
  patch(slot.track, { ...box, ...ringAngles(1) })
  patch(slot.fill, { ...box, ...ringAngles(progress) })
  patch(slot.play, { x: cx - PLAY / 2, y: cy - PLAY / 2 })
  patch(slot.dur, { x: tx, y: rect.y + 14, w: tw, h: 28, align_h: mine ? align.RIGHT : align.LEFT })
  patch(slot.cap, {
    x: tx,
    y: rect.y + 44,
    w: tw,
    h: 44,
    align_h: mine ? align.RIGHT : align.LEFT,
  })
  patch(slot.tm, {
    x: mine ? rect.x + rect.w - 120 : rect.x,
    y: rect.y + CARD_BODY_H,
    w: 120,
    h: BUBBLE.timeH,
    align_h: mine ? align.RIGHT : align.LEFT,
  })
  setText(slot.dur, duration)
  setText(slot.cap, fitLines(caption, tw, TYPE.caption, 2).join('\n'))
  setText(slot.tm, time)
  ;[slot.bg, slot.inner, slot.track, slot.play, slot.dur, slot.cap, slot.tm].forEach((w) => setVisible(w, true))
  setVisible(slot.fill, progress > 0)
}

export function hideCard(slot) {
  ;[slot.bg, slot.inner, slot.track, slot.fill, slot.play, slot.dur, slot.cap, slot.tm].forEach((w) => setVisible(w, false))
}

// Симметричная кнопка нижней панели: высота 52, по умолчанию тёмная поверхность #1D2027.
// outline — тонкая обводка, accent — заливка акцентом раздела (текст чёрный).
export function panelButton({ x, y, w = 136, h = 52, text, accent = null, outline = false, onTap }) {
  if (outline) {
    createWidget(widget.FILL_RECT, { x: x - 1, y: y - 1, w: w + 2, h: h + 2, radius: Math.floor(h / 2) + 1, color: COLOR.outline })
  }
  return createWidget(widget.BUTTON, {
    x,
    y,
    w,
    h,
    radius: Math.floor(h / 2),
    text,
    text_size: TYPE.body,
    color: accent ? COLOR.ink : COLOR.text,
    normal_color: accent || COLOR.surfaceAlt,
    press_color: COLOR.surface,
    click_func: () => {
      haptic()
      if (onTap) onTap()
    },
  })
}

// Строка чата: карточка 72 px, круглый аватар 44 px с буквой, имя 24 px, превью 18 px серым.
export function chatRowSlot() {
  const slot = { onTap: null }
  slot.bg = createWidget(widget.BUTTON, {
    x: 0,
    y: 0,
    w: 1,
    h: 1,
    radius: RADIUS.card,
    text: '',
    normal_color: COLOR.surface,
    press_color: COLOR.surfaceAlt,
    click_func: () => {
      haptic()
      if (slot.onTap) slot.onTap()
    },
  })
  slot.av = createWidget(widget.FILL_RECT, { x: 0, y: 0, w: 44, h: 44, radius: 22, color: COLOR.surfaceAlt })
  slot.letter = createWidget(widget.TEXT, { x: 0, y: 0, w: 44, h: 44, text: '', text_size: TYPE.body, color: COLOR.ink, align_h: align.CENTER_H, align_v: align.CENTER_V })
  slot.name = createWidget(widget.TEXT, { x: 0, y: 0, w: 1, h: 1, text: '', text_size: 24, color: COLOR.text, align_h: align.LEFT, align_v: align.CENTER_V })
  slot.snip = createWidget(widget.TEXT, { x: 0, y: 0, w: 1, h: 1, text: '', text_size: TYPE.caption, color: COLOR.textDim, align_h: align.LEFT, align_v: align.CENTER_V })
  hideChatRow(slot)
  return slot
}

export function showChatRow(slot, rect, { letter, color, name, snip, onTap = null }) {
  slot.onTap = onTap
  patch(slot.bg, { x: rect.x, y: rect.y, w: rect.w, h: rect.h })
  patch(slot.av, { x: rect.x + 14, y: rect.y + (rect.h - 44) / 2, w: 44, h: 44, radius: 22, color: parseInt(color.slice(1), 16) })
  patch(slot.letter, { x: rect.x + 14, y: rect.y + (rect.h - 44) / 2, w: 44, h: 44 })
  patch(slot.name, { x: rect.x + 72, y: rect.y + 10, w: rect.w - 84, h: 32 })
  patch(slot.snip, { x: rect.x + 72, y: rect.y + 42, w: rect.w - 84, h: 24 })
  setText(slot.letter, letter)
  setText(slot.name, name)
  setText(slot.snip, snip)
  ;[slot.bg, slot.av, slot.letter, slot.name, slot.snip].forEach((w) => setVisible(w, true))
}

export function hideChatRow(slot) {
  ;[slot.bg, slot.av, slot.letter, slot.name, slot.snip].forEach((w) => setVisible(w, false))
}

// Верхняя строка для экранов без статуса: время или заголовок мелко по центру. Оставлено для страниц тестов.
export function topBar(text) {
  return createWidget(widget.TEXT, {
    x: 0,
    y: 40,
    w: SCREEN.W,
    h: 28,
    text,
    text_size: TYPE.caption,
    color: COLOR.textDim,
    align_h: align.CENTER_H,
    align_v: align.CENTER_V,
  })
}

// Пузырь сообщения (старая версия без пула, используется страницами тестов).
export function bubble({ x, y, w, h, text, mine = false, accent = COLOR.ai, size = TYPE.body }) {
  createWidget(widget.FILL_RECT, { x, y, w, h, radius: RADIUS.bubble, color: mine ? accent : COLOR.surface })
  return label({
    x: x + 14,
    y: y + 8,
    w: w - 28,
    h: h - 16,
    text,
    size,
    color: mine ? COLOR.ink : COLOR.text,
    alignH: mine ? align.RIGHT : align.LEFT,
  })
}

// Кольцо прогресса (создаётся один раз). Используется плитками на экране тестов.
export function ring({ cx, cy, r, lw = 6, progress = 0, color = COLOR.success }) {
  const box = { x: cx - r, y: cy - r, w: 2 * r, h: 2 * r, radius: r, line_width: lw }
  createWidget(widget.ARC, { ...box, ...ringAngles(1), color: COLOR.surfaceAlt })
  if (progress > 0) createWidget(widget.ARC, { ...box, ...ringAngles(progress), color })
}

// Круглая плитка 140 px для меню и тестов.
export function tile({ cx, cy, label: title, glyph, icon = null, accent, sub = '', ringState = null, onTap }) {
  const r = 70
  createWidget(widget.BUTTON, {
    x: cx - r,
    y: cy - r,
    w: 2 * r,
    h: 2 * r,
    radius: r,
    text: '',
    normal_color: COLOR.surface,
    press_color: COLOR.surfaceAlt,
    click_func: () => {
      haptic()
      if (onTap) onTap()
    },
  })
  if (ringState) ring({ cx, cy, r: r - 4, lw: 4, progress: ringState.progress, color: ringState.color })
  if (icon) {
    // Нативный IMG с PNG из assets/icons/. ⚠ Путь src и auto_scale не проверены на часах (E-UI).
    createWidget(widget.IMG, { x: cx - 28, y: cy - 62, w: 56, h: 56, src: icon, auto_scale: true })
  } else {
    createWidget(widget.FILL_RECT, { x: cx - 26, y: cy - 60, w: 52, h: 52, radius: 26, color: accent })
    label({ x: cx - 26, y: cy - 60, w: 52, h: 52, text: glyph, size: TYPE.heading, color: COLOR.ink })
  }
  label({ x: cx - 58, y: cy - 2, w: 116, h: 32, text: title })
  if (sub) label({ x: cx - 48, y: cy + 30, w: 96, h: 22, text: sub, size: TYPE.caption, color: COLOR.textDim })
}
