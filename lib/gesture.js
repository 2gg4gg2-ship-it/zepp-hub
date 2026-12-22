// Прокрутка пальцем: жесты страницы (свайп вверх, вниз, влево, вправо). Вместо кнопок вверх / вниз.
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
      callback: (event) => {
        if (event === interaction.GESTURE_UP && handlers.up) handlers.up()
        else if (event === interaction.GESTURE_DOWN && handlers.down) handlers.down()
        else if (event === interaction.GESTURE_RIGHT && handlers.right) handlers.right()
        else if (event === interaction.GESTURE_LEFT && handlers.left) handlers.left()
        return true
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
