// Воспроизведение MP3 голосового: файл в data:, start() только после события PREPARE.
// API @zos/media и @zos/fs по документации Zepp OS, на часах не проверено (E3).
import { create, id } from '@zos/media'
import * as fs from '@zos/fs'

const FILE = 'tg_voice.mp3'

export function createVoicePlayer() {
  let player = null
  let timer = null
  function stop() {
    if (timer) clearInterval(timer)
    timer = null
    if (!player) return
    try {
      player.stop()
      player.release()
    } catch (e) {
      console.log('[player] stop: ' + String(e))
    }
    player = null
  }
  // bytes: Uint8Array, seconds: длительность из Telegram (для кольца).
  function play(bytes, seconds, { onProgress, onDone, onError }) {
    stop()
    try {
      fs.writeFileSync({ path: FILE, data: bytes.buffer })
      player = create(id.PLAYER)
      const mine = player
      player.addEventListener(player.event.PREPARE, (ok) => {
        if (mine !== player) return
        if (!ok) {
          stop()
          return onError(new Error('плеер не подготовил файл'))
        }
        player.start()
        const started = Date.now()
        const total = Math.max(1, Number(seconds) || 1) * 1000
        timer = setInterval(() => {
          const p = Math.min(1, (Date.now() - started) / total)
          onProgress(p)
          // Запас 1,5 с на случай, если событие COMPLETE не придёт.
          if (Date.now() - started > total + 1500) {
            stop()
            onDone()
          }
        }, 250)
      })
      player.addEventListener(player.event.COMPLETE, () => {
        if (mine !== player) return
        stop()
        onDone()
      })
      player.setSource(player.source.FILE, { file: 'data://' + FILE })
      player.prepare()
    } catch (e) {
      stop()
      onError(e)
    }
  }
  return { play, stop }
}
