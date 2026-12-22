// Прокрутка пальцем: жесты страницы (свайп вверх, вниз, вправо). Вместо кнопок вверх / вниз.
// Не проверено на часах (E-UI): имена onGesture / offGesture и GESTURE_* из @zos/interaction по документации Zepp OS.
// Импорт пространством имён: если API нет, страница работает без жестов и пишет причину в лог.
import * as interaction from '@zos/interaction'

let active = false

export function onSwipe(handlers = {}) {
  try {
    if (typeof interaction.onGesture !== 'function') {
      console.log('[gesture] onGesture недоступен: прокрутка жестом не работает (E-UI)')
      return false
    }
    interaction.onGesture({
      // true = жест обработан страницей и системное действие отменяется. Иначе работает системный «назад».
      callback: (event) => {
        if (event === interaction.GESTURE_UP && handlers.up) return handlers.up() !== false
        if (event === interaction.GESTURE_DOWN && handlers.down) return handlers.down() !== false
        if (event === interaction.GESTURE_RIGHT && handlers.right) return handlers.right() === true
        return false
      },
    })
    active = true
    return true
  } catch (e) {
    console.log('[gesture] ' + (e && e.message ? e.message : String(e)))
    return false
  }
}

export function offSwipe() {
  if (!active) return
  try {
    if (typeof interaction.offGesture === 'function') interaction.offGesture()
  } catch (e) {
    console.log('[gesture] off: ' + (e && e.message ? e.message : String(e)))
  }
  active = false
}
