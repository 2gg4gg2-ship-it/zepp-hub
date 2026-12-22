import { BasePage } from '@zeppos/zml/base-page'
import { create, id, codec } from '@zos/media'
import { back } from '@zos/router'
import * as fs from '@zos/fs'
import { background, statusBar, title, label, pill } from '../lib/components.js'
import { createTextList } from '../lib/readlist.js'
import { encodeBytes, chunksOf } from '../lib/b64.js'
import { CHUNK_CHARS } from '../lib/dictaphone.js'
import { SHZ_SEC, shzLabel, trackFromResponse, addHistory, historyRows, shareText } from '../lib/shazam.js'
import { loadHistory, saveHistory } from '../lib/history.js'
import { errText, setVisible, setText } from '../lib/ui.js'
import { COLOR, TYPE } from '../lib/theme.js'

// Утилита «Карманный Shazam»: фрагмент 6 с на часах -> Side Service -> мост (/device/shazam, shazamio).
// Поток: SHZ_START, SHZ_CHUNK x N, SHZ_RECOGNIZE. Результат сохраняется в историю на часах (data://shazam_history.json).
// «В Избранное» отправляет название трека через TG_SEND в Saved Messages, только по нажатию.
// Не проверено на часах: RECORDER (E3), readFileSync и writeFileSync для истории (E-SHZ1), таймаут 13 с на
// распознавание (E-SHZ2), библиотеку shazamio на телефоне (E-SHZ3).
const CLIP = 'data://shazam_clip.opus'
const HIST = 'data://shazam_history.json'

let stopStatus = null

function readBytes(path) {
  const buf = fs.readFileSync({ path, options: { encoding: 'binary' } })
  return new Uint8Array(buf)
}

function writeBytes(path, bytes) {
  // Форма вызова writeFileSync проверяется на часах (E-SHZ1). Ошибка ловится в saveHistory.
  fs.writeFileSync({ path, data: bytes.buffer, options: { encoding: 'binary' } })
}

function clockNow() {
  try {
    const d = new Date()
    const p = (n) => (n < 10 ? '0' + n : String(n))
    return p(d.getHours()) + ':' + p(d.getMinutes())
  } catch (e) {
    return ''
  }
}

Page(
  BasePage({
    build() {
      const page = this
      background()
      stopStatus = statusBar().stop
      const titleW = title('Мелодия')

      const S = { phase: 'idle', sec: 0, hint: '', track: null } // idle | rec | busy | result | notfound | history | error
      let recorder = null
      let tick = null
      let history = loadHistory(() => readBytes(HIST))

      const hintW = label({ x: 90, y: 100, w: 300, h: 96, text: '', size: TYPE.body, color: COLOR.text })
      const hintSmallW = label({ x: 90, y: 292, w: 300, h: 24, text: '', size: TYPE.caption, color: COLOR.textDim })
      const resultList = createTextList({ x: 90, y: 100, w: 300, h: 190 })
      const histList = createTextList({ x: 90, y: 100, w: 300, h: 216 })

      const listenPill = pill({ x: 90, y: 200, w: 300, h: 56, text: 'Слушать (6 сек)', icon: 'waves', accent: COLOR.ai, onTap: () => listen() })
      const historyPill = pill({ x: 90, y: 266, w: 300, h: 56, text: 'История', icon: 'clock', outline: true, onTap: () => showHistory() })
      const backPill = pill({ x: 140, y: 330, w: 200, h: 56, text: 'Назад', icon: 'back', outline: true, onTap: () => back() })
      const stopPill = pill({ x: 140, y: 214, w: 200, h: 56, text: 'Стоп', icon: 'stop', accent: COLOR.error, onTap: () => stopRec() })
      const savePill = pill({ x: 76, y: 324, w: 200, h: 56, text: 'В Избранное', icon: 'bookmark', accent: COLOR.telegram, onTap: () => saveFav() })
      const againPill = pill({ x: 284, y: 324, w: 120, h: 56, text: 'Заново', outline: true, onTap: () => listen() })
      const retryPill = pill({ x: 76, y: 324, w: 200, h: 56, text: 'Заново', accent: COLOR.ai, onTap: () => listen() })
      const errBackPill = pill({ x: 284, y: 324, w: 120, h: 56, text: 'Назад', outline: true, onTap: () => back() })
      const histBackPill = pill({ x: 140, y: 324, w: 200, h: 56, text: 'Назад', icon: 'back', outline: true, onTap: () => showIdle() })

      const idleW = [listenPill, historyPill, backPill]
      const recW = [stopPill]
      const resW = [savePill, againPill]
      const notW = [retryPill, errBackPill]
      const histW = [histBackPill]

      function render() {
        const p = S.phase
        setText(titleW, p === 'history' ? 'История' : 'Мелодия')
        const showHint = p === 'idle' || p === 'rec' || p === 'busy' || p === 'notfound' || p === 'error'
        setVisible(hintW, showHint)
        setText(hintW, p === 'rec' ? shzLabel(S.sec) : S.hint)
        setVisible(hintSmallW, p === 'result')
        setText(hintSmallW, p === 'result' ? S.hint : '')
        idleW.forEach((w) => setVisible(w, p === 'idle'))
        recW.forEach((w) => setVisible(w, p === 'rec'))
        resW.forEach((w) => setVisible(w, p === 'result'))
        notW.forEach((w) => setVisible(w, p === 'notfound' || p === 'error'))
        histW.forEach((w) => setVisible(w, p === 'history'))
        resultList.show(p === 'result')
        histList.show(p === 'history')
      }

      function showIdle() {
        S.phase = 'idle'
        S.hint = 'Включите музыку рядом и нажмите «Слушать»'
        render()
      }

      function showHistory() {
        S.phase = 'history'
        histList.setParagraphs(historyRows(history))
        render()
      }

      function fail(msg) {
        clearInterval(tick)
        tick = null
        S.phase = 'error'
        S.hint = 'Не получилось: ' + msg
        render()
      }

      function listen() {
        S.phase = 'rec'
        S.sec = 0
        render()
        try {
          recorder = create(id.RECORDER)
          recorder.setFormat(codec.OPUS, { target_file: CLIP })
          recorder.start()
        } catch (e) {
          return fail('запись не запустилась (' + errText(e) + ')')
        }
        tick = setInterval(() => {
          S.sec += 1
          if (S.sec >= SHZ_SEC) return stopRec()
          render()
        }, 1000)
      }

      function stopRec() {
        clearInterval(tick)
        tick = null
        try {
          if (recorder) recorder.stop()
        } catch (e) {
          return fail('остановка записи (' + errText(e) + ')')
        }
        S.phase = 'busy'
        S.hint = 'Распознаю мелодию…'
        render()
        setTimeout(sendAudio, 400)
      }

      function sendChunk(parts, i) {
        if (i >= parts.length) return Promise.resolve()
        return page
          .request({ method: 'SHZ_CHUNK', params: { i, data: parts[i] } })
          .then((r) => {
            if (!r || !r.ok) throw new Error((r && r.error) || 'кусок не принят')
            return sendChunk(parts, i + 1)
          })
      }

      function sendAudio() {
        let parts
        try {
          parts = chunksOf(encodeBytes(readBytes(CLIP)), CHUNK_CHARS)
        } catch (e) {
          return fail('файл записи (' + errText(e) + ')')
        }
        page
          .request({ method: 'SHZ_START', params: { n: parts.length } })
          .then((r) => {
            if (!r || !r.ok) throw new Error((r && r.error) || 'Side не принял запись')
            return sendChunk(parts, 0)
          })
          .then(() => page.request({ method: 'SHZ_RECOGNIZE', params: {} }))
          .then((r) => {
            const track = trackFromResponse(r)
            if (!track) throw new Error((r && r.error) || 'нет ответа моста')
            if (!track.found) {
              S.phase = 'notfound'
              S.hint = 'Не узнал мелодию. Поднесите часы ближе к музыке и повторите.'
              render()
              return
            }
            S.track = track
            history = addHistory(history, track, clockNow())
            const saved = saveHistory((bytes) => writeBytes(HIST, bytes), history)
            S.phase = 'result'
            S.hint = saved ? 'Сохранено в истории' : 'История только до выхода из приложения'
            resultList.setParagraphs(['Трек: ' + track.title, track.artist ? 'Исполнитель: ' + track.artist : 'Исполнитель не указан'])
            render()
          })
          .catch((err) => fail(errText(err)))
      }

      function saveFav() {
        if (!S.track) return
        S.hint = 'Сохраняю в Избранное…'
        render()
        page
          .request({ method: 'TG_SEND', params: { chat: 'me', text: shareText(S.track), reply_to: null } })
          .then((r) => {
            if (!r || !r.ok) throw new Error((r && r.error) || 'нет ответа')
            S.hint = 'Сохранено в Избранное'
            render()
          })
          .catch((err) => {
            S.hint = 'Не сохранилось: ' + errText(err)
            render()
          })
      }

      showIdle()
    },
    onDestroy() {
      if (stopStatus) stopStatus()
      stopStatus = null
    },
  })
)
