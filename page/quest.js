import { BasePage } from '@zeppos/zml/base-page'
import { back } from '@zos/router'
import { background, statusBar, title, label, pill } from '../lib/components.js'
import { createTextList } from '../lib/readlist.js'
import { GENRES, genreTitle, questSystem, QUEST_START, turnMessage, parseQuest, trimHistory } from '../lib/quest.js'
import { fitOne } from '../lib/text.js'
import { errText, setVisible, setText } from '../lib/ui.js'
import { COLOR, TYPE } from '../lib/theme.js'

// Утилита «Текстовый AI-квест (Бесконечная RPG)».
// Жанр -> AI_CHAT с системным промптом (сцена + три варианта) -> игрок выбирает кнопку -> новый ход.
// История хода (до шести сообщений) уходит в /ai/chat с каждым ходом. Ничего не сохраняется между запусками.
// Не проверено на часах: длительность ответа ИИ относительно таймаута часов (E-QST1), перенос длинной сцены в списке (E-UI).
// Экраны: genre (выбор жанра), scene (сцена, кнопка «Варианты»), choices (три варианта), busy, error.

let cleanup = null

Page(
  BasePage({
    build() {
      const page = this
      background()
      const stopStatus = statusBar().stop
      let reqId = 0
      const titleW = title('AI-квест')

      const S = { phase: 'genre', genre: null, scene: '', options: [], history: [], hint: '' }
      let lastReq = null // { message, history } для повтора после ошибки

      const hintW = label({ x: 90, y: 100, w: 300, h: 216, text: '', size: TYPE.body, color: COLOR.text })
      const genreHintW = label({ x: 90, y: 100, w: 300, h: 24, text: 'Выберите жанр: нейросеть придумает сцену', size: TYPE.caption, color: COLOR.textDim })
      const sceneList = createTextList({ x: 90, y: 100, w: 300, h: 216 })

      const genrePills = GENRES.map((g, i) =>
        pill({ x: 90, y: 130 + i * 66, w: 300, h: 56, text: g.title, icon: g.icon, outline: true, onTap: () => pickGenre(g.id) })
      )
      const genreBack = pill({ x: 140, y: 324, w: 200, h: 56, text: 'Назад', icon: 'back', outline: true, onTap: () => back() })

      const variantsPill = pill({ x: 76, y: 324, w: 200, h: 56, text: 'Варианты', icon: 'puzzle', accent: COLOR.ai, onTap: () => showChoices() })
      const genrePill = pill({ x: 284, y: 324, w: 120, h: 56, text: 'Жанр', outline: true, onTap: () => showGenre() })

      const optionPills = [0, 1, 2].map((i) =>
        pill({ x: 90, y: 120 + i * 70, w: 300, h: 56, text: '', size: TYPE.caption, outline: true, onTap: () => choose(i) })
      )
      const sceneBack = pill({ x: 140, y: 324, w: 200, h: 56, text: 'Назад', icon: 'back', outline: true, onTap: () => showScene() })

      const retryPill = pill({ x: 76, y: 324, w: 200, h: 56, text: 'Ещё раз', accent: COLOR.ai, onTap: () => retry() })
      const errGenrePill = pill({ x: 284, y: 324, w: 120, h: 56, text: 'Жанр', outline: true, onTap: () => showGenre() })

      const cancelPill = pill({ x: 140, y: 324, w: 200, h: 56, text: 'Отмена', icon: 'close', outline: true, onTap: () => cancel() })

      function cancel() {
        reqId++
        if (S.scene) showScene()
        else showGenre()
      }

      // Текст кнопок вариантов: setText у группы pill меняет подпись без пересоздания виджета.
      function setOptionTexts() {
        optionPills.forEach((p, i) => setText(p, S.options[i] ? fitOne(S.options[i], 262, TYPE.caption) : ''))
      }

      function render() {
        const p = S.phase
        setText(titleW, p === 'genre' ? 'AI-квест' : p === 'choices' ? 'Ваш ход' : genreTitle(S.genre))
        setVisible(hintW, p === 'busy' || p === 'error')
        setText(hintW, S.hint)
        setVisible(genreHintW, p === 'genre')
        sceneList.show(p === 'scene')
        genrePills.forEach((w) => setVisible(w, p === 'genre'))
        setVisible(genreBack, p === 'genre')
        setVisible(variantsPill, p === 'scene')
        setVisible(genrePill, p === 'scene')
        optionPills.forEach((w, i) => setVisible(w, p === 'choices' && i < S.options.length))
        setVisible(sceneBack, p === 'choices')
        setVisible(cancelPill, p === 'busy')
        setVisible(retryPill, p === 'error')
        setVisible(errGenrePill, p === 'error')
      }

      function showGenre() {
        S.phase = 'genre'
        S.history = []
        render()
      }

      function showScene() {
        S.phase = 'scene'
        sceneList.setParagraphs(S.scene ? [S.scene] : [''])
        render()
      }

      function showChoices() {
        S.phase = 'choices'
        render()
      }

      function fail(msg, req) {
        lastReq = req || lastReq
        S.phase = 'error'
        S.hint = 'Не получилось: ' + msg
        render()
      }

      function ask(req) {
        lastReq = req
        S.phase = 'busy'
        S.hint = S.scene ? 'Пишу продолжение…' : 'Придумываю первую сцену…'
        render()
        const id = ++reqId
        page
          .request({ method: 'AI_CHAT', params: { message: req.message, history: req.history, system: questSystem(genreTitle(S.genre)) } })
          .then((r) => {
            if (id !== reqId) return
            if (!r || !r.ok) throw new Error((r && r.error) || 'нет ответа ИИ')
            const parsed = parseQuest(r.reply)
            if (!parsed) throw new Error('ИИ ответил не по формату')
            S.scene = parsed.scene
            S.options = parsed.options
            S.history = trimHistory(req.history.concat([{ role: 'user', content: req.message }, { role: 'assistant', content: r.reply }]))
            setOptionTexts()
            showScene()
          })
          .catch((err) => {
            if (id === reqId) fail(errText(err), req)
          })
      }

      function pickGenre(id) {
        S.genre = id
        S.scene = ''
        S.options = []
        S.history = []
        ask({ message: QUEST_START, history: [] })
      }

      function choose(i) {
        const opt = S.options[i]
        if (!opt) return
        ask({ message: turnMessage(opt), history: S.history })
      }

      function retry() {
        if (lastReq) ask(lastReq)
        else showGenre()
      }

      cleanup = () => {
        reqId++
        stopStatus()
      }
      showGenre()
    },
    onDestroy() {
      if (cleanup) cleanup()
      cleanup = null
    },
  })
)
