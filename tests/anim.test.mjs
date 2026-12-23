import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createAnimator, EASE } from './lib/anim.js'

function fakeTimers() {
  const ticks = []
  let now = 0
  return {
    clock: () => now,
    setTick: (fn, ms) => {
      ticks.push({ fn, ms })
      return ticks.length
    },
    clearTick: (id) => {
      ticks[id - 1] = null
    },
    advance(ms) {
      now += ms
      for (const t of ticks) if (t) t.fn()
    },
    live: () => ticks.filter(Boolean).length,
    now: () => now,
  }
}

test('твин доходит до цели и останавливает таймер', () => {
  const f = fakeTimers()
  const a = createAnimator({ clock: f.clock, setTick: f.setTick, clearTick: f.clearTick })
  let last = null
  let done = false
  a.to({ from: 0, to: 4, ms: 120, update: (v) => (last = v), done: () => (done = true) })
  assert.equal(f.live(), 1)
  f.advance(33)
  f.advance(33)
  f.advance(200)
  assert.equal(last, 4)
  assert.equal(done, true)
  assert.equal(a.active(), 0)
  assert.equal(f.live(), 0, 'таймер остановлен при пустой очереди')
})

test('второй твин с тем же key заменяет первый', () => {
  const f = fakeTimers()
  const a = createAnimator({ clock: f.clock, setTick: f.setTick, clearTick: f.clearTick })
  const calls = []
  a.to({ key: 'press', from: 0, to: 4, ms: 80, update: (v) => calls.push(['a', v]) })
  a.to({ key: 'press', from: 4, to: 0, ms: 120, update: (v) => calls.push(['b', v]) })
  assert.equal(a.active(), 1)
  f.advance(200)
  assert.ok(calls.every(([who]) => who === 'b'), 'старый твин больше не вызывается')
})

test('отмена и destroy очищают таймер и не вызывают колбэки', () => {
  const f = fakeTimers()
  const a = createAnimator({ clock: f.clock, setTick: f.setTick, clearTick: f.clearTick })
  let hits = 0
  a.to({ from: 0, to: 1, ms: 100, update: () => hits++ })
  a.destroy()
  f.advance(500)
  assert.equal(hits, 0)
  assert.equal(f.live(), 0)
})

test('ошибка в update не ломает общий цикл', () => {
  const f = fakeTimers()
  const a = createAnimator({ clock: f.clock, setTick: f.setTick, clearTick: f.clearTick })
  let ok = 0
  a.to({ key: 'bad', from: 0, to: 1, ms: 50, update: () => { throw new Error('x') } })
  a.to({ key: 'good', from: 0, to: 1, ms: 50, update: () => ok++ })
  f.advance(100)
  assert.ok(ok > 0)
})

test('EASE.out: начало и конец на месте, в середине быстрее линейного', () => {
  assert.equal(EASE.out(0), 0)
  assert.equal(EASE.out(1), 1)
  assert.ok(EASE.out(0.5) > 0.5)
  assert.equal(EASE.inOut(0), 0)
  assert.equal(EASE.inOut(1), 1)
})
