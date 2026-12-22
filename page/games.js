import { BasePage } from '@zeppos/zml/base-page'
import { createWidget, widget, prop } from '@zos/ui'
import { back } from '@zos/router'
import { background, statusBar, title, label, pill } from '../lib/components.js'
import { onSwipe, offSwipe } from '../lib/gesture.js'
import { setVisible, setText } from '../lib/ui.js'
import { COLOR, TYPE } from '../lib/theme.js'
import {
  newBoard, spawn, play, canMove, hasTile, newSapper, reveal, toggleFlag, flagCount,
  LAYOUT_2048, LAYOUT_SAPPER, cellRect, TOP_ROW_Y, STATUS_Y, tileStyle, sapperStyle,
} from '../lib/games.js'

// Офлайн-игры: «2048» (свайпы по экрану) и «Сапёр» 6×6 (режим «Открыть» / «Флаг»).
// Без интернета и телефона. Сетка — 36 кнопок-клеток, которые переставляются под выбранную игру.
// Canvas в Zepp OS нет: сетка рисуется виджетами (BUTTON), это проверяется на часах (E-GAME1).
// Свайпы — lib/gesture.js (E-UI). Клетки 38–50 px: меньше рекомендуемых 56 px, потому что сетка
// должна целиком лежать в безопасной зоне круга (см. tests/games.test.mjs).

const CELLS = 36

Page(
  BasePage({
    build() {
      background()
      statusBar()
      const titleW = title('Офлайн-игры')
      const statusW = label({ x: 90, y: STATUS_Y, w: 300, h: 22, text: '', size: TYPE.caption, color: COLOR.textDim })

      // Меню
      const g2048Pill = pill({ x: 90, y: 140, w: 300, h: 56, text: '2048', icon: 'grid', accent: COLOR.tests, onTap: () => start2048() })
      const sapperPill = pill({ x: 90, y: 210, w: 300, h: 56, text: 'Сапёр', icon: 'mine', outline: true, onTap: () => startSapper() })
      const hubBack = pill({ x: 140, y: 324, w: 200, h: 56, text: 'Назад', icon: 'back', outline: true, onTap: () => back() })

      // Верхний ряд игры: «Назад» к меню и кнопка действия («Заново» или режим сапёра)
      const navBack = pill({ x: 84, y: TOP_ROW_Y, w: 120, h: 56, text: 'Меню', icon: 'back', outline: true, onTap: () => showMenu() })
      const actPill = pill({ x: 276, y: TOP_ROW_Y, w: 120, h: 56, text: 'Заново', outline: true, onTap: () => onAction() })

      // Клетки: одна пара BUTTON на каждую позицию, переставляются через prop.MORE.
      const cells = []
      for (let i = 0; i < CELLS; i++) {
        const w = createWidget(widget.BUTTON, {
          x: 0,
          y: 0,
          w: 10,
          h: 10,
          radius: 8,
          text: '',
          text_size: 22,
          color: COLOR.text,
          normal_color: COLOR.surface,
          press_color: COLOR.surfaceAlt,
          click_func: () => onCell(i),
        })
        setVisible(w, false)
        cells.push(w)
      }

      const G = { mode: 'menu', board: null, score: 0, sap: null, flagMode: false }

      function place(i, layout, style) {
        const r = cellRect(layout, i)
        cells[i].setProperty(prop.MORE, {
          x: r.x,
          y: r.y,
          w: r.w,
          h: r.h,
          radius: layout === LAYOUT_2048 ? 10 : 6,
          normal_color: style.bg,
          color: style.color || COLOR.text,
          text: style.text || '',
          text_size: style.size || 22,
        })
        setVisible(cells[i], true)
      }

      function hideCells() {
        cells.forEach((c) => setVisible(c, false))
      }

      function render() {
        const menu = G.mode === 'menu'
        const g = G.mode === '2048'
        const s = G.mode === 'sapper'
        setText(titleW, menu ? 'Офлайн-игры' : g ? '2048' : 'Сапёр')
        setVisible(g2048Pill, menu)
        setVisible(sapperPill, menu)
        setVisible(hubBack, menu)
        setVisible(navBack, !menu)
        setVisible(actPill, !menu)
        setVisible(statusW, !menu)
        if (menu) {
          setText(statusW, '')
          hideCells()
          return
        }
        if (g) {
          setText(actPill, 'Заново')
          G.board.forEach((v, i) => place(i, LAYOUT_2048, tileStyle(v)))
          for (let i = G.board.length; i < CELLS; i++) setVisible(cells[i], false)
          setText(statusW, 'Счёт: ' + G.score + ' · свайп по экрану')
        } else {
          const sap = G.sap
          for (let i = 0; i < sap.n * sap.n; i++) place(i, LAYOUT_SAPPER, sapperStyle(sap, i))
          for (let i = sap.n * sap.n; i < CELLS; i++) setVisible(cells[i], false)
          const over = sap.state !== 'play'
          setText(actPill, over ? 'Заново' : G.flagMode ? 'Флаг' : 'Открыть')
          const msg =
            sap.state === 'lost' ? 'Мина! Нажмите «Заново»' :
            sap.state === 'won' ? 'Победа! Нажмите «Заново»' :
            'Мины: ' + sap.minesCount + ' · Флаги: ' + flagCount(sap)
          setText(statusW, msg)
        }
      }

      function showMenu() {
        offSwipe()
        G.mode = 'menu'
        render()
      }

      function start2048() {
        G.mode = '2048'
        G.board = newBoard()
        spawn(G.board)
        spawn(G.board)
        G.score = 0
        onSwipe({
          up: () => turn('up'),
          down: () => turn('down'),
          left: () => turn('left'),
          right: () => turn('right'),
        })
        render()
      }

      function turn(dir) {
        if (G.mode !== '2048') return
        const r = play(G.board, dir)
        if (!r.moved) return
        G.board = r.board
        G.score += r.gained
        if (!canMove(G.board)) setText(statusW, 'Ходов нет. Счёт: ' + G.score)
        else if (hasTile(G.board)) setText(statusW, '2048 есть! Счёт: ' + G.score)
        render()
      }

      function startSapper() {
        offSwipe()
        G.mode = 'sapper'
        G.sap = newSapper()
        G.flagMode = false
        render()
      }

      function onCell(i) {
        if (G.mode !== 'sapper') return
        if (G.sap.state !== 'play') return
        if (G.flagMode) toggleFlag(G.sap, i)
        else reveal(G.sap, i)
        render()
      }

      function onAction() {
        if (G.mode === '2048') return start2048()
        if (G.mode === 'sapper') {
          if (G.sap.state !== 'play') return startSapper()
          G.flagMode = !G.flagMode
          render()
        }
      }

      showMenu()
    },
    onDestroy() {
      offSwipe()
    },
  })
)
