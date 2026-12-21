import { push } from '@zos/router'
import { COLOR } from '../lib/theme.js'
import { background, topBar, tile } from '../lib/components.js'

// Экран тестов: четыре плитки, кольцо по краю показывает результат.
// Результаты пишем вручную после каждого теста на часах: 'ok' или 'fail'.
// Сохранения пока нет: после перезапуска приложения кольца снова пустые.
const RESULTS = {
  glyph: undefined,
  keyboard: undefined,
  record: undefined,
  zml: undefined,
}

const TESTS = [
  { id: 'glyph', cx: 140, cy: 175, label: 'Кириллица', glyph: 'Аа', page: 'page/glyph' },
  { id: 'keyboard', cx: 340, cy: 175, label: 'Ввод', glyph: 'ABC', page: 'page/keyboard' },
  { id: 'record', cx: 140, cy: 335, label: 'Запись', glyph: 'REC', page: 'page/record' },
  { id: 'zml', cx: 340, cy: 335, label: 'Worker', glyph: 'API', page: 'page/zml' },
]

function statusRing(id) {
  if (RESULTS[id] === 'ok') return { progress: 1, color: COLOR.success }
  if (RESULTS[id] === 'fail') return { progress: 1, color: COLOR.error }
  return { progress: 0, color: COLOR.success }
}

Page({
  build() {
    background()
    const done = TESTS.filter((t) => RESULTS[t.id] === 'ok').length
    topBar(`Проверено ${done} из ${TESTS.length}`)
    TESTS.forEach((t) =>
      tile({
        cx: t.cx,
        cy: t.cy,
        label: t.label,
        glyph: t.glyph,
        accent: COLOR.tests,
        ringState: statusRing(t.id),
        onTap: () => push({ url: t.page }),
      })
    )
  },
  onDestroy() {},
})
