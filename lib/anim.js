// Общий аниматор страницы: один таймер на 33 мс (≈30 кадров/с), список активных твинов.
// Таймер останавливается, когда очередь пуста; destroy() очищает всё (вызывать из onDestroy).
// Вся логика чистая и проверяется в Node (tests/anim.test.mjs). Таймер на часах не проверен (E-UI).

export const EASE = {
  out: (t) => 1 - Math.pow(1 - t, 3), // быстрый старт, мягкая остановка
  inOut: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
}

export function createAnimator({ frameMs = 33, clock = () => Date.now(), setTick = setInterval, clearTick = clearInterval } = {}) {
  const tweens = new Map() // key -> { from, to, ms, start, ease, update, done }
  let timer = null
  let dead = false

  function step(now) {
    for (const [key, tw] of [...tweens]) {
      const k = Math.min(1, Math.max(0, (now - tw.start) / tw.ms))
      try {
        tw.update(tw.from + (tw.to - tw.from) * tw.ease(k))
      } catch (e) {
        console.log('[anim] update: ' + String(e))
      }
      if (k >= 1) {
        tweens.delete(key)
        if (tw.done) {
          try {
            tw.done()
          } catch (e) {
            console.log('[anim] done: ' + String(e))
          }
        }
      }
    }
    if (tweens.size === 0) stopTimer()
  }

  function startTimer() {
    if (timer || dead) return
    timer = setTick(() => step(clock()), frameMs)
  }

  function stopTimer() {
    if (timer) clearTick(timer)
    timer = null
  }

  return {
    // Новый твин с тем же key заменяет старый (например, повторное нажатие не копит анимации).
    to({ from, to, ms, ease = EASE.out, update, done = null, key = Symbol('tween') }) {
      tweens.delete(key)
      tweens.set(key, { from, to, ms: Math.max(1, ms), start: clock(), ease, update, done })
      startTimer()
      return key
    },
    cancel(key) {
      tweens.delete(key)
      if (tweens.size === 0) stopTimer()
    },
    active: () => tweens.size,
    running: () => timer !== null,
    // Для тестов: продвинуть время без таймера.
    step,
    destroy() {
      dead = true
      tweens.clear()
      stopTimer()
    },
  }
}
