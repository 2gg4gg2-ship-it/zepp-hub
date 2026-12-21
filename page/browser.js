import { BasePage } from '@zeppos/zml/base-page'
import { createWidget, widget, prop } from '@zos/ui'
import { back } from '@zos/router'
import { background, statusBar, title, label, pill } from '../lib/components.js'
import { createKeyboard } from '../lib/keyboard.js'
import { createRowList } from '../lib/list.js'
import { fitLines, fitOne, looksLikeUrl, normalizeUrl } from '../lib/text.js'
import { errText, setVisible, setText } from '../lib/ui.js'
import { COLOR, TYPE, RADIUS } from '../lib/theme.js'

// Модуль 2: текстовый браузер. Поиск и чтение идут через Worker:
//   WEB_SEARCH -> /web/search?q=...      WEB_READ -> /web/read?url=...&from=...
// Результаты — карточки на #14161B с подсветкой центральной строки (lib/list.js).
// Статья — читалка: SCROLL_LIST, строки переносятся по пикселям (fitLines, 22 px, ширина 296).
// Внизу статьи две кнопки: «Ещё» (следующая часть) и «ИИ» (пересказ или вопрос по статье).
// Не проверено на часах: prop.VISIBLE у SCROLL_LIST, item_focus_change_func (E-UI), касание текста внутри списка.

let stopStatus = null // остановка таймера строки статуса

const READ_W = 296 // ширина строки текста статьи (поле 300 px, запас 4)
const READ_LINE = 30 // высота строки текста: 22 px шрифт + интерлиньяж

const READ_TPL = {
  type_id: 1,
  item_height: READ_LINE,
  item_bg_color: COLOR.bg,
  item_bg_radius: 0,
  text_view: [{ x: 2, y: 0, w: READ_W, h: READ_LINE, key: 't', color: COLOR.text, text_size: TYPE.body }],
  text_view_count: 1,
  image_view: [],
  image_view_count: 0,
}

// Обновление данных обычного списка (читалка). Без подсветки.
function setList(list, rows, keepPosition = false) {
  list.setProperty(prop.UPDATE_DATA, {
    data_type_config: rows.length ? [{ start: 0, end: rows.length - 1, type_id: 1 }] : [],
    data_type_config_count: rows.length ? 1 : 0,
    data_array: rows,
    data_count: rows.length,
    on_page: keepPosition ? 1 : 0,
  })
}

Page(
  BasePage({
    build() {
      const page = this
      background()
      stopStatus = statusBar().stop
      const titleW = title('Браузер')

      const homeW = []
      const resW = []
      const readW = []
      const aiW = []
      let readList = null
      let results = []
      let article = null // { url, title, rows, next, total }
      let loading = false
      let answerShown = false // показан ответ ИИ вместо статьи
      let kbAsk = false // клавиатура открыта для вопроса к ИИ
      let screen = 'home'
      let prevScreen = 'home'

      // Переключение экранов. Клавиатура — отдельный экран, его показывает kb.open().
      function show(name) {
        screen = name
        kb.close()
        aiW.forEach((w) => setVisible(w, false))
        homeW.forEach((w) => setVisible(w, name === 'home'))
        resW.forEach((w) => setVisible(w, name === 'results'))
        readW.forEach((w) => setVisible(w, name === 'read'))
        if (name === 'results') resList.show(true)
        else resList.show(false)
      }

      function openKbd(opts) {
        if (screen !== 'kbd') prevScreen = screen
        screen = 'kbd'
        ;[...homeW, ...resW, ...readW, ...aiW].forEach((w) => setVisible(w, false))
        resList.show(false)
        kb.open(opts)
      }

      function closeKbd() {
        show(prevScreen)
      }

      function headerText() {
        if (!article) return ''
        const end = article.next == null ? ' · конец' : ''
        return fitOne(article.title + end, 240, TYPE.heading)
      }

      // ---------- поиск ----------

      function openSearch(q) {
        results = []
        show('results')
        setText(titleW, fitOne('Ищу: ' + q, 240, TYPE.heading))
        resList.setRows([])
        page
          .request({ method: 'WEB_SEARCH', params: { q } })
          .then((res) => {
            if (!res || !res.ok) throw new Error((res && res.error) || 'нет ответа')
            results = (res.results || []).slice(0, 10)
            if (!results.length) {
              setText(titleW, 'Ничего не нашлось')
              return
            }
            setText(titleW, fitOne('Результатов: ' + results.length, 240, TYPE.heading))
            resList.setRows(results.map((r) => ({ title: fitOne(r.title, 268, TYPE.body), snip: fitOne(r.snippet || r.url, 268, TYPE.caption) })))
          })
          .catch((err) => setText(titleW, fitOne('Ошибка: ' + errText(err), 240, TYPE.heading)))
      }

      function openResult(index) {
        const r = results[index]
        if (r) openArticle(r.url, 'results')
      }

      // ---------- чтение ----------

      function openArticle(url, from) {
        prevScreen = from
        article = { url, title: '', rows: [], next: 0, total: 0 }
        answerShown = false
        show('read')
        setText(titleW, 'Загружаю…')
        setList(readList, [])
        fetchPage(0, true)
      }

      function fetchPage(offset, first) {
        if (loading || !article) return
        loading = true
        const target = article
        page
          .request({ method: 'WEB_READ', params: { url: target.url, from: offset } })
          .then((res) => {
            loading = false
            if (!res || !res.ok) throw new Error((res && res.error) || 'нет ответа')
            if (article !== target) return // пользователь ушёл на другую статью
            target.url = res.url || target.url
            target.title = res.title || target.url
            for (const block of res.blocks || []) {
              for (const line of fitLines(block, READ_W, TYPE.body)) target.rows.push({ t: line })
              target.rows.push({ t: '' })
            }
            target.next = res.next
            target.total = res.total
            setText(titleW, headerText())
            setList(readList, target.rows, !first)
          })
          .catch((err) => {
            loading = false
            setText(titleW, fitOne('Ошибка: ' + errText(err), 240, TYPE.heading))
          })
      }

      function loadMore() {
        if (!article || loading || answerShown) return
        if (article.next == null) {
          setText(titleW, headerText())
          return
        }
        setText(titleW, 'Загружаю…')
        fetchPage(article.next, false)
      }

      // ---------- клавиатура ----------

      const kb = createKeyboard({
        onSubmit: (text) => {
          if (!text) return
          kb.clear()
          if (kbAsk) {
            kbAsk = false
            show('read')
            ask('Ответь по-русски, опираясь на текст статьи. Вопрос: ' + text)
            return
          }
          if (looksLikeUrl(text)) openArticle(normalizeUrl(text), 'home')
          else openSearch(text)
        },
        onCancel: () => {
          kbAsk = false
          closeKbd()
        },
      })

      // ---------- ИИ: пересказ и вопрос по статье (AI_CHAT через Worker) ----------

      function setAiMenu(on) {
        aiW.forEach((w) => setVisible(w, on))
      }

      function ask(instruction) {
        if (!article || !article.rows.length) return
        setAiMenu(false)
        const text = article.rows
          .map((r) => r.t)
          .join(' ')
          .slice(0, 1800)
        setText(titleW, 'ИИ думает…')
        page
          .request({ method: 'AI_CHAT', params: { message: instruction + '\n\n' + text, history: [] } })
          .then((res) => {
            if (!res || !res.ok) throw new Error((res && res.error) || 'нет ответа')
            answerShown = true
            setText(titleW, 'Ответ ИИ')
            const lines = []
            for (const line of fitLines(res.reply, READ_W, TYPE.body)) lines.push({ t: line })
            setList(readList, lines)
          })
          .catch((err) => setText(titleW, fitOne('ИИ: ' + errText(err), 240, TYPE.heading)))
      }

      // «Назад» в меню ИИ: если показан ответ, возвращает статью; иначе уходит к предыдущему экрану.
      function backFromAi() {
        setAiMenu(false)
        if (answerShown && article) {
          answerShown = false
          setText(titleW, headerText())
          setList(readList, article.rows)
          return
        }
        show(prevScreen === 'results' ? 'results' : 'home')
      }

      // ---------- главная ----------

      homeW.push(pill({ x: 90, y: 120, w: 300, h: 56, text: 'Поиск', size: TYPE.body, accent: COLOR.browser, onTap: () => openKbd({ lang: 'ru', draft: '' }) }))
      homeW.push(pill({ x: 90, y: 192, w: 300, h: 56, text: 'Открыть ссылку', size: TYPE.body, onTap: () => openKbd({ lang: 'en', draft: 'https://' }) }))
      homeW.push(pill({ x: 140, y: 324, w: 200, h: 56, text: 'Назад', icon: 'back', size: TYPE.body, onTap: () => back() }))

      // ---------- результаты ----------

      const resList = createRowList({ x: 90, y: 100, w: 300, h: 216, onTap: (i) => openResult(i) })
      resW.push(pill({ x: 140, y: 324, w: 200, h: 56, text: 'Назад', icon: 'back', size: TYPE.body, onTap: () => show('home') }))

      // ---------- чтение ----------

      readList = createWidget(widget.SCROLL_LIST, {
        x: 90,
        y: 100,
        w: 300,
        h: 216,
        item_config: [READ_TPL],
        item_config_count: 1,
        data_array: [],
        data_count: 0,
      })
      readW.push(readList)
      readW.push(pill({ x: 84, y: 324, w: 140, h: 56, text: 'Ещё', size: TYPE.body, onTap: () => loadMore() }))
      readW.push(pill({ x: 236, y: 324, w: 148, h: 56, text: 'ИИ', icon: 'sparkle', size: TYPE.body, accent: COLOR.ai, onTap: () => setAiMenu(true) }))

      // Меню ИИ создаётся последним, поэтому лежит поверх читалки.
      aiW.push(createWidget(widget.FILL_RECT, { x: 80, y: 128, w: 320, h: 212, radius: RADIUS.card, color: COLOR.surface }))
      aiW.push(pill({ x: 100, y: 140, w: 280, h: 56, text: 'Пересказать', icon: 'sparkle', size: TYPE.body, accent: COLOR.ai, onTap: () => ask('Перескажи кратко по-русски, до четырёх предложений.') }))
      aiW.push(
        pill({
          x: 100,
          y: 204,
          w: 280,
          h: 56,
          text: 'Задать вопрос',
          icon: 'keyboard',
          size: TYPE.body,
          onTap: () => {
            kbAsk = true
            openKbd({ lang: 'ru', draft: '' })
          },
        })
      )
      aiW.push(pill({ x: 100, y: 268, w: 280, h: 56, text: 'Назад', icon: 'back', size: TYPE.body, onTap: () => backFromAi() }))

      show('home')
    },
    onDestroy() {
      if (stopStatus) stopStatus()
      stopStatus = null
    },
  })
)
