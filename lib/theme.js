// Дизайн-система Zepp Hub: цвета, шрифтовая шкала, отступы, анимации и геометрия круглого экрана.
// Единственный источник значений: страницы и компоненты берут всё отсюда, ничего не пишут вручную.
// Файл без импортов, поэтому геометрию проверяют тесты в Node (см. тесты вне репозитория).

// Amazfit Active Max: 480×480, круг радиусом 240.
export const SCREEN = { W: 480, H: 480, CX: 240, CY: 240, R: 240 }

// Безопасная зона: каждый угол элемента не дальше SAFE_R от центра, то есть не ближе 24 px к краю.
export const SAFE_MARGIN = 24
export const SAFE_R = SCREEN.R - SAFE_MARGIN

// Минимальная область касания для кнопок интерфейса (правило заказчика).
// Исключение — буквы клавиатуры, см. KEY_LETTER в lib/kbd.js и раздел «Отклонения» в ответе.
export const TAP_MIN = 56

export const COLOR = {
  bg: 0x000000,
  surface: 0x14161b, // карточки, входящие пузыри
  surfaceAlt: 0x1d2027, // нажатое состояние и вторичные элементы
  text: 0xf5f7fa,
  textDim: 0x8a93a3,
  ink: 0x000000, // текст на цветной заливке
  ai: 0x8b7cff,
  aiMine: 0x6c5ce7, // мой пузырь в ИИ-чате: глубже, белый текст контрастнее на AMOLED
  cardDim: 0x181c24, // приглушённый фон внутри кольца кружка
  outline: 0x2e3440, // тонкая обводка тёмных кнопок
  browser: 0x4da3ff,
  telegram: 0x2aabee,
  tests: 0xffb84d,
  error: 0xff5a5f,
  success: 0x3dd68c,
}

// Шкала 40 / 32 / 26 / 22 / 18. Основной текст не меньше 22, подписи 18 — только там, где без них не обойтись.
export const TYPE = { display: 40, title: 32, heading: 26, body: 22, caption: 18 }

export const SPACE = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 }

// pill = TAP_MIN / 2: у кнопки-таблетки полное скругление по высоте.
export const RADIUS = { pill: 28, card: 20, bubble: 18, input: 14, key: 12 }

// Длительности в миллисекундах. Нажатие — 80–150 мс по брифу.
export const ANIM = {
  pressMs: 120,
  pulseMs: 900,
  typingMs: 300,
  successMs: 400,
}

// Хорда круга на высоте y: ширина видимой части экрана. 0 вне круга.
export function chordWidth(y) {
  const d = y - SCREEN.CY
  const r2 = SCREEN.R * SCREEN.R - d * d
  return r2 > 0 ? 2 * Math.sqrt(r2) : 0
}

// Горизонтальный отрезок безопасной зоны для прямоугольника между yTop и yBottom.
// Берём самую далёкую от центра строку: по ней ограничивается ширина.
export function safeSpan(yTop, yBottom) {
  const dy = Math.max(Math.abs(yTop - SCREEN.CY), Math.abs(yBottom - SCREEN.CY))
  const r2 = SAFE_R * SAFE_R - dy * dy
  if (r2 < 0) return null
  const half = Math.sqrt(r2)
  return { left: SCREEN.CX - half, right: SCREEN.CX + half }
}

// Все четыре угла прямоугольника лежат внутри безопасной зоны.
export function rectInSafe(x, y, w, h) {
  return [
    [x, y],
    [x + w, y],
    [x, y + h],
    [x + w, y + h],
  ].every(([px, py]) => {
    const dx = px - SCREEN.CX
    const dy = py - SCREEN.CY
    return dx * dx + dy * dy <= SAFE_R * SAFE_R
  })
}

// Ряд элементов по центру экрана: возвращает левый x каждого элемента.
export function centerRow(widths, gap) {
  const total = widths.reduce((a, b) => a + b, 0) + gap * (widths.length - 1)
  let x = SCREEN.CX - total / 2
  return widths.map((w) => {
    const at = Math.round(x)
    x += w + gap
    return at
  })
}

// Углы дуги для виджета ARC: 0° — три часа, отсчёт от верха (−90°). Полный круг держим чуть меньше 360°,
// иначе начало и конец совпадают и дуга может пропасть.
export function ringAngles(progress) {
  const p = Math.max(0, Math.min(1, progress))
  return { start_angle: -90, end_angle: -90 + 359.9 * p }
}
