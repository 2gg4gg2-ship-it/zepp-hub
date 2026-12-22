// Офлайн-игры: 2048 и Сапёр, геометрия сетки в безопасной зоне. Запуск: tests/run.sh
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { newBoard, spawn, slideLine, move, play, canMove, hasTile, emptyCells,
  newSapper, reveal, toggleFlag, cellLabel, neighbours, placeMines, flagCount,
  LAYOUT_2048, LAYOUT_SAPPER, cellRect, gridSize, TOP_ROW_Y, STATUS_Y, SAP_MINES } from './lib/games.js'
import { rectInSafe } from './lib/theme.js'

// Детерминированный генератор: для тестов нужна воспроизводимость.
function seq(values) {
  let i = 0
  return () => values[i++ % values.length]
}

test('сдвиг линии: слияние один раз за ход и очки', () => {
  assert.deepEqual(slideLine([2, 2, 2, 2]), { line: [4, 4, 0, 0], gained: 8 })
  assert.deepEqual(slideLine([2, 0, 2, 4]), { line: [4, 4, 0, 0], gained: 4 })
  assert.deepEqual(slideLine([4, 4, 8, 0]), { line: [8, 8, 0, 0], gained: 8 })
  assert.deepEqual(slideLine([0, 0, 0, 2]), { line: [2, 0, 0, 0], gained: 0 })
})

test('сдвиг по всем четырём направлениям на эталонном поле', () => {
  const b = [
    2, 2, 0, 0,
    0, 0, 4, 0,
    8, 0, 0, 8,
    0, 0, 0, 2,
  ]
  assert.deepEqual(move(b, 'left').board.slice(0, 4), [4, 0, 0, 0])
  assert.deepEqual(move(b, 'left').board.slice(8, 12), [16, 0, 0, 0])
  assert.deepEqual(move(b, 'right').board.slice(0, 4), [0, 0, 0, 4])
  assert.deepEqual(move(b, 'up').board.slice(0, 4), [2, 2, 4, 8])
  assert.deepEqual(move(b, 'down').board.slice(12, 16), [8, 2, 4, 2])
  assert.equal(move(b, 'left').gained, 4 + 16)
})

test('ход без изменения не засчитывается и не добавляет плитку', () => {
  const b = [2, 4, 8, 16, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
  const r = play(b.slice(), 'left', seq([0.5]))
  assert.equal(r.moved, false)
  assert.deepEqual(r.board, b)
})

test('ход меняет поле и добавляет ровно одну плитку 2 или 4', () => {
  const b = newBoard()
  b[0] = 2
  const r = play(b, 'right', seq([0.0, 0.5])) // первая пустая клетка и 2 (rnd < 0.9)
  assert.equal(r.moved, true)
  assert.equal(r.board.filter((v) => v).length, 2)
  assert.ok(r.board.includes(2))
})

test('новая плитка: 4 с вероятностью 10%', () => {
  const b = newBoard()
  spawn(b, seq([0.0, 0.95]))
  assert.equal(b[0], 4)
})

test('конец игры: нет пустых клеток и равных соседей', () => {
  const full = [2, 4, 2, 4, 4, 2, 4, 2, 2, 4, 2, 4, 4, 2, 4, 2]
  assert.equal(canMove(full), false)
  full[5] = 4
  assert.equal(canMove(full), true)
  assert.equal(hasTile([2048, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), true)
  assert.equal(emptyCells(newBoard()).length, 16)
})

test('сапёр: мины не ставятся на первую открытую клетку и соседей с нулём открывается', () => {
  const g = newSapper()
  reveal(g, 0, seq([0.1, 0.3, 0.5, 0.7, 0.9, 0.2, 0.4, 0.6]))
  assert.equal(g.mine[0], 0)
  assert.equal(g.open[0], true)
  assert.equal(g.mine.reduce((s, v) => s + v, 0), SAP_MINES)
  assert.equal(g.state === 'lost', false)
})

test('сапёр: подсчёт мин вокруг клетки', () => {
  const g = newSapper(3, 1)
  g.mine = new Uint8Array(9)
  g.mine[4] = 1 // центр
  g.count = new Uint8Array(9)
  for (let i = 0; i < 9; i++) for (const j of neighbours(i, 3)) g.count[i] += g.mine[j]
  g.first = false
  assert.equal(g.count[0], 1)
  assert.equal(g.count[1], 1)
  assert.equal(g.count[4], 0)
})

test('сапёр: открытие мины проигрывает и открывает все мины', () => {
  const g = newSapper(3, 1)
  g.mine = new Uint8Array(9)
  g.mine[8] = 1
  g.count = new Uint8Array(9)
  for (let i = 0; i < 9; i++) for (const j of neighbours(i, 3)) g.count[i] += g.mine[j]
  g.first = false
  reveal(g, 8)
  assert.equal(g.state, 'lost')
  assert.equal(g.open[8], true)
  assert.equal(cellLabel(g, 8), '*')
})

test('сапёр: флаг ставится и снимается, на открытую клетку не ставится', () => {
  const g = newSapper(3, 1)
  g.mine = new Uint8Array(9)
  g.count = new Uint8Array(9)
  g.first = false
  toggleFlag(g, 0)
  assert.equal(cellLabel(g, 0), '!')
  assert.equal(flagCount(g), 1)
  toggleFlag(g, 0)
  assert.equal(flagCount(g), 0)
  reveal(g, 4)
  toggleFlag(g, 4)
  assert.equal(g.flag[4], false)
})

test('сапёр: победа, когда открыты все безопасные клетки', () => {
  const g = newSapper(2, 1)
  g.mine = new Uint8Array([1, 0, 0, 0])
  g.count = new Uint8Array([0, 1, 1, 1])
  g.first = false
  reveal(g, 3)
  reveal(g, 1)
  reveal(g, 2)
  assert.equal(g.state, 'won')
})

test('расстановка мин: ровно minesCount и без стартовой клетки', () => {
  const g = newSapper(6, 6)
  placeMines(g, 14, seq([0.3, 0.6, 0.9, 0.1, 0.45, 0.75, 0.05, 0.25, 0.65, 0.85]))
  assert.equal(g.mine.reduce((s, v) => s + v, 0), 6)
  assert.equal(g.mine[14], 0)
})

test('геометрия: все клетки и кнопки верхнего ряда внутри безопасной зоны круга', () => {
  for (const layout of [LAYOUT_2048, LAYOUT_SAPPER]) {
    const count = layout.n * layout.n
    for (let i = 0; i < count; i++) {
      const r = cellRect(layout, i)
      assert.ok(rectInSafe(r.x, r.y, r.w, r.h), `клетка ${i} вне безопасной зоны: ${JSON.stringify(r)}`)
      assert.ok(r.w >= 36, 'клетка меньше 36 px: ' + r.w)
    }
    assert.ok(gridSize(layout.n, layout.cell, layout.gap) <= 300, 'сетка шире 300 px')
  }
  // Кнопки верхнего ряда: «Назад» (84, 92, 120×56) и правая кнопка (276, 92, 120×56).
  assert.ok(rectInSafe(84, TOP_ROW_Y, 120, 56))
  assert.ok(rectInSafe(276, TOP_ROW_Y, 120, 56))
  assert.ok(rectInSafe(90, STATUS_Y, 300, 22))
})

test('геометрия: сетки центрируются по горизонтали', () => {
  for (const layout of [LAYOUT_2048, LAYOUT_SAPPER]) {
    const first = cellRect(layout, 0)
    const last = cellRect(layout, layout.n * layout.n - 1)
    const left = first.x
    const right = last.x + last.w
    assert.ok(Math.abs((left + right) / 2 - 240) < 0.5, 'сетка не по центру: ' + left + '..' + right)
  }
})
