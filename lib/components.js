// Компоненты экранов: фон, строка статуса, кнопки с иконками, пузыри, карточки кружков, плитки.
// Все размеры и цвета берутся из lib/theme.js. Эмодзи и символы-глифы не используем: иконки — PNG из assets/icons/.
// Не проверено на часах: отклик вибрации (E-VIB), align.LEFT/RIGHT, Time/Battery из @zos/sensor (E-UI),
// setInterval на странице (E-UI), касание под текстом и иконкой поверх BUTTON (E-UI), prop.MORE для IMG (E-UI).
import { createWidget, widget, align, text_style, prop } from '@zos/ui'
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
// Источник: @zos/sensor (классы Time и Battery, по документации Zepp OS). Проверить на часах (E-UI).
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

// ---------- иконки и кнопки ----------

// Путь к PNG из assets/default.r/icons/ (относительно папки ресурсов target): name — mic, keyboard, sparkle, play, stop, close, back, pencil, check, backspace.
// size 24 или 28; tone 'w' — белая (на акценте и графите), 'k' — чёрная (на светлой клавише).
export function iconSrc(name, size = 24, tone = 'w') {
  return `icons/${name}-${tone}${size}.png`
}

// Затемнение цвета для нажатого состояния (accent × 0.75).
function shade(c, k = 0.75) {
  const r = Math.floor(((c >> 16) & 255) * k)
  const g = Math.floor(((c >> 8) & 255) * k)
  const b = Math.floor((c & 255) * k)
  return (r << 16) | (g << 8) | b
}

// Единый вид кнопки-таблетки: accent — заливка акцентом, outline — графит с обводкой 1 px, иначе — графит.
// Без иконки это штатная BUTTON с текстом (центрирование делает платформа).
// С иконкой: BUTTON без текста (касание), иконка слева с отступом 14 px, подпись по центру остатка.
// Возвращает виджет либо группу с тем же интерфейсом setProperty (VISIBLE, TEXT), поэтому setVisible/setText работают.
export function pill({ x, y, w, h = TAP_MIN, text = '', size = TYPE.body, accent = null, outline = false, icon = null, iconSize = 24, onTap }) {
  const radius = Math.min(RADIUS.pill, Math.floor(h / 2))
  const bgColor = accent || (outline ? COLOR.surface : COLOR.surfaceAlt)
  const fg = accent ? COLOR.ink : COLOR.text
  const press = accent ? shade(accent) : COLOR.surfaceAlt
  const click = () => {
    haptic()
    if (onTap) onTap()
  }
  if (!icon) {
    if (outline) createWidget(widget.FILL_RECT, { x: x - 1, y: y - 1, w: w + 2, h: h + 2, radius: radius + 1, color: COLOR.outline })
    return createWidget(widget.BUTTON, {
      x,
      y,
      w,
      h,
      radius,
      text,
      text_size: size,
      color: fg,
      normal_color: bgColor,
      press_color: press,
      click_func: click,
    })
  }
  const parts = { all: [] }
  if (outline) parts.all.push(createWidget(widget.FILL_RECT, { x: x - 1, y: y - 1, w: w + 2, h: h + 2, radius: radius + 1, color: COLOR.outline }))
  parts.all.push(createWidget(widget.BUTTON, { x, y, w, h, radius, text: '', normal_color: bgColor, press_color: press, click_func: click }))
  const iy = y + Math.floor((h - iconSize) / 2)
  const names = Array.isArray(icon) ? icon : [icon]
  parts.icons = {}
  names.forEach((name, i) => {
    const im = createWidget(widget.IMG, { x: x + 14, y: iy, w: iconSize, h: iconSize, src: iconSrc(name, iconSize, 'w'), auto_scale: true })
    parts.icons[name] = im
    parts.all.push(im)
    if (i > 0) setVisible(im, false)
  })
  const tx = x + 14 + iconSize + 8
  const tlabel = createWidget(widget.TEXT, {
    x: tx,
    y,
    w: x + w - 14 - tx,
    h,
    text,
    text_size: size,
    color: fg,
    align_h: align.CENTER_H,
    align_v: align.CENTER_V,
  })
  parts.all.push(tlabel)
  parts.label = tlabel
  parts.current = names[0]
  return group(parts)
}

// Группа виджетов с интерфейсом виджета: setVisible и setText обновляют всё сразу.
function group(parts) {
  return {
    parts,
    setProperty(key, value) {
      if (key === prop.VISIBLE) {
        parts.all.forEach((w) => w.setProperty(prop.VISIBLE, value))
        if (!value) return
        // Показываем только текущую иконку, остальные остаются скрытыми.
        Object.keys(parts.icons).forEach((n) => {
          if (n !== parts.current) setVisible(parts.icons[n], false)
        })
      } else if (key === prop.TEXT) {
        setText(parts.label, value)
      }
    },
  }
}

// Переключает иконку группы (например, микрофон -> стоп). Виджеты уже созданы, меняется только видимость.
export function setPillIcon(p, name) {
  if (!p || !p.parts || !p.parts.icons[name]) return
  p.parts.current = name
  Object.keys(p.parts.icons).forEach((n) => setVisible(p.parts.icons[n], n === name))
}

// Кнопка панели внизу экрана: 52 px, симметричная пара по ширине.
export function panelButton({ x, y, w = 136, h = 52, text, accent = null, outline = false, icon = null, onTap }) {
  return pill({ x, y, w, h, text, size: TYPE.body, accent, outline, icon, onTap })
}

// ---------- пузыри, карточки, строки ----------

// Пузырь: графитовая подложка с обводкой 1 px (входящие), либо заливка акцентом (мои). Текст поверх.
// Касание — BUTTON-подложка. Пул переиспользуется.
export function bubbleSlot() {
  const slot = { onTap: null }
  slot.ol = createWidget(widget.FILL_RECT, { x: 0, y: 0, w: 1, h: 1, radius: RADIUS.bubble + 1, color: COLOR.outline })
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
  patch(slot.ol, { x: rect.x - 1, y: rect.y - 1, w: rect.w + 2, h: bodyH + 2 })
  patch(slot.bg, { x: rect.x, y: rect.y, w: rect.w, h: bodyH, normal_color: mine ? accent : COLOR.surface, press_color: mine ? shade(accent) : COLOR.surfaceAlt })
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
  setVisible(slot.ol, !mine)
  setVisible(slot.bg, true)
  setVisible(slot.tx, true)
  setVisible(slot.tm, Boolean(time))
}

export function hideBubble(slot) {
  setVisible(slot.ol, false)
  setVisible(slot.bg, false)
  setVisible(slot.tx, false)
  setVisible(slot.tm, false)
}

// Круглая карточка кружка или голосового: плашка #161B24 с обводкой 1 px, кольцо прогресса 3 px (#1D8FE1)
// вокруг круглой кнопки play (белая иконка play). Текст справа: длительность и расшифровка.
// 2.5 px из брифа: line_width в Zepp OS целый, поэтому 3 px. Меняется в RING.lw.
const CARD_BODY_H = 112
const RING = { r: 46, lw: 3 }
const PLAY = 56
const PLAY_ICON = 28

export function cardSlot() {
  const slot = { onPlay: null, onTap: null, box: null }
  slot.ol = createWidget(widget.FILL_RECT, { x: 0, y: 0, w: 1, h: 1, radius: RADIUS.card + 1, color: COLOR.outline })
  slot.bg = createWidget(widget.BUTTON, {
    x: 0,
    y: 0,
    w: 1,
    h: 1,
    radius: RADIUS.card,
    text: '',
    normal_color: COLOR.cardDim,
    press_color: COLOR.cardDim,
    click_func: () => {
      if (slot.onTap) slot.onTap()
    },
  })
  slot.inner = createWidget(widget.FILL_RECT, { x: 0, y: 0, w: 1, h: 1, radius: RING.r - 2, color: COLOR.surface })
  slot.track = createWidget(widget.ARC, { x: 0, y: 0, w: 1, h: 1, radius: RING.r, line_width: RING.lw, color: COLOR.surfaceAlt, ...ringAngles(1) })
  slot.fill = createWidget(widget.ARC, { x: 0, y: 0, w: 1, h: 1, radius: RING.r, line_width: RING.lw, color: COLOR.telegram, ...ringAngles(0) })
  slot.playBg = createWidget(widget.BUTTON, {
    x: 0,
    y: 0,
    w: PLAY,
    h: PLAY,
    radius: PLAY / 2,
    text: '',
    normal_color: COLOR.surface,
    press_color: COLOR.surfaceAlt,
    click_func: () => {
      haptic()
      if (slot.onPlay) slot.onPlay()
    },
  })
  slot.playIcon = createWidget(widget.IMG, { x: 0, y: 0, w: PLAY_ICON, h: PLAY_ICON, src: iconSrc('play', PLAY_ICON, 'w'), auto_scale: true })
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
// progress 0..1: дуга прогресса; без воспроизведения 0 (дуги не видно).
export function showCard(slot, rect, { mine = false, duration = '', caption = '', time = '', progress = 0, onPlay = null, onTap = null }) {
  slot.onPlay = onPlay
  slot.onTap = onTap
  const cx = mine ? rect.x + rect.w - 58 : rect.x + 58
  const cy = rect.y + 56
  const box = { x: cx - RING.r, y: cy - RING.r, w: 2 * RING.r, h: 2 * RING.r }
  const tx = mine ? rect.x + 10 : rect.x + 124
  const tw = rect.w - 134
  patch(slot.ol, { x: rect.x - 1, y: rect.y - 1, w: rect.w + 2, h: CARD_BODY_H + 2 })
  patch(slot.bg, { x: rect.x, y: rect.y, w: rect.w, h: CARD_BODY_H })
  patch(slot.inner, { x: cx - (RING.r - 2), y: cy - (RING.r - 2), w: 2 * (RING.r - 2), h: 2 * (RING.r - 2), radius: RING.r - 2 })
  slot.box = box
  patch(slot.track, { ...box, ...ringAngles(1) })
  patch(slot.fill, { ...box, ...ringAngles(progress) })
  patch(slot.playBg, { x: cx - PLAY / 2, y: cy - PLAY / 2 })
  patch(slot.playIcon, { x: cx - PLAY_ICON / 2, y: cy - PLAY_ICON / 2 })
  patch(slot.dur, { x: tx, y: rect.y + 14, w: tw, h: 28, align_h: mine ? align.RIGHT : align.LEFT })
  patch(slot.cap, { x: tx, y: rect.y + 44, w: tw, h: 44, align_h: mine ? align.RIGHT : align.LEFT })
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
  ;[slot.ol, slot.bg, slot.inner, slot.track, slot.playBg, slot.playIcon, slot.dur, slot.cap, slot.tm].forEach((w) => setVisible(w, true))
  setVisible(slot.fill, progress > 0)
}

export function setCardProgress(slot, progress) {
  if (!slot.box) return
  patch(slot.fill, { ...slot.box, ...ringAngles(progress) })
  setVisible(slot.fill, progress > 0)
}

export function hideCard(slot) {
  ;[slot.ol, slot.bg, slot.inner, slot.track, slot.fill, slot.playBg, slot.playIcon, slot.dur, slot.cap, slot.tm].forEach((w) => setVisible(w, false))
}

// Строка чата: карточка 72 px с обводкой, круглый аватар 44 px с буквой, имя 24 px, превью 18 px серым.
export function chatRowSlot() {
  const slot = { onTap: null }
  slot.ol = createWidget(widget.FILL_RECT, { x: 0, y: 0, w: 1, h: 1, radius: RADIUS.card + 1, color: COLOR.outline })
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
  slot.letter = createWidget(widget.TEXT, { x: 0, y: 0, w: 44, h: 44, text: '', text_size: TYPE.body, color: COLOR.text, align_h: align.CENTER_H, align_v: align.CENTER_V })
  slot.name = createWidget(widget.TEXT, { x: 0, y: 0, w: 1, h: 1, text: '', text_size: 24, color: COLOR.text, align_h: align.LEFT, align_v: align.CENTER_V })
  slot.snip = createWidget(widget.TEXT, { x: 0, y: 0, w: 1, h: 1, text: '', text_size: TYPE.caption, color: COLOR.textDim, align_h: align.LEFT, align_v: align.CENTER_V })
  hideChatRow(slot)
  return slot
}

export function showChatRow(slot, rect, { letter, color, name, snip, onTap = null }) {
  slot.onTap = onTap
  patch(slot.ol, { x: rect.x - 1, y: rect.y - 1, w: rect.w + 2, h: rect.h + 2 })
  patch(slot.bg, { x: rect.x, y: rect.y, w: rect.w, h: rect.h })
  patch(slot.av, { x: rect.x + 14, y: rect.y + (rect.h - 44) / 2, w: 44, h: 44, radius: 22, color: parseInt(color.slice(1), 16) })
  patch(slot.letter, { x: rect.x + 14, y: rect.y + (rect.h - 44) / 2, w: 44, h: 44 })
  patch(slot.name, { x: rect.x + 72, y: rect.y + 10, w: rect.w - 84, h: 32 })
  patch(slot.snip, { x: rect.x + 72, y: rect.y + 42, w: rect.w - 84, h: 24 })
  setText(slot.letter, letter)
  setText(slot.name, name)
  setText(slot.snip, snip)
  ;[slot.ol, slot.bg, slot.av, slot.letter, slot.name, slot.snip].forEach((w) => setVisible(w, true))
}

export function hideChatRow(slot) {
  ;[slot.ol, slot.bg, slot.av, slot.letter, slot.name, slot.snip].forEach((w) => setVisible(w, false))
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

// Пузырь сообщения (без пула, для страниц тестов).
export function bubble({ x, y, w, h, text, mine = false, accent = COLOR.ai, size = TYPE.body }) {
  if (!mine) createWidget(widget.FILL_RECT, { x: x - 1, y: y - 1, w: w + 2, h: h + 2, radius: RADIUS.bubble + 1, color: COLOR.outline })
  createWidget(widget.FILL_RECT, { x, y, w, h, radius: RADIUS.bubble, color: mine ? accent : COLOR.surface })
  return label({
    x: x + BUBBLE.padX,
    y: y + BUBBLE.padY,
    w: w - 2 * BUBBLE.padX,
    h: h - 2 * BUBBLE.padY,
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

// Круглая плитка 140 px для меню и тестов: графитовый круг с обводкой, иконка 56 px, подпись под ней.
export function tile({ cx, cy, label: title, glyph, icon = null, accent, sub = '', ringState = null, onTap, r = 70 }) {
  createWidget(widget.FILL_RECT, { x: cx - r - 1, y: cy - r - 1, w: 2 * r + 2, h: 2 * r + 2, radius: r + 1, color: COLOR.outline })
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
    // Нативный IMG с PNG из assets/icons/. Путь src и auto_scale проверить на часах (E-UI).
    createWidget(widget.IMG, { x: cx - 28, y: cy - 62, w: 56, h: 56, src: icon, auto_scale: true })
  } else {
    createWidget(widget.FILL_RECT, { x: cx - 26, y: cy - 60, w: 52, h: 52, radius: 26, color: accent })
    label({ x: cx - 26, y: cy - 60, w: 52, h: 52, text: glyph, size: TYPE.heading, color: COLOR.ink })
  }
  label({ x: cx - 58, y: cy - 2, w: 116, h: 32, text: title })
  if (sub) label({ x: cx - 48, y: cy + 30, w: 96, h: 22, text: sub, size: TYPE.caption, color: COLOR.textDim })
}
