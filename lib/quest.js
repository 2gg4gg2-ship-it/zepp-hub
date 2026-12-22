// AI-квест: жанры, системный промпт для /ai/chat, разбор ответа нейросети на сцену и три варианта.
// Чистая логика (tests/quest.test.mjs). Сеть и экран — в page/quest.js и app-side/index.js.
import { clip } from './text.js'

export const GENRES = [
  { id: 'cyber', title: 'Киберпанк', icon: 'bolt' },
  { id: 'survival', title: 'Выживание', icon: 'tent' },
  { id: 'detective', title: 'Детектив', icon: 'magnifier' },
]

export function genreTitle(id) {
  const g = GENRES.find((x) => x.id === id)
  return g ? g.title : GENRES[0].title
}

export const OPTION_MAX = 24 // символов в варианте: при подписи 18 px кнопка 300 px вмещает примерно 24
export const HISTORY_MAX = 6 // последних сообщений, которые уходят в ИИ с каждым ходом

export function questSystem(genre) {
  return (
    'Ты ведёшь текстовую игру-квест на русском языке. Жанр: ' + genre + '. ' +
    'Пиши по-русски, без markdown, без эмодзи и без пояснений. ' +
    'Ответ строго в таком виде:\n' +
    'Сцена: 3–4 коротких предложения о том, что видит игрок.\n' +
    '1. первый вариант действия, не длиннее 24 символов\n' +
    '2. второй вариант действия, не длиннее 24 символов\n' +
    '3. третий вариант действия, не длиннее 24 символов\n' +
    'Не пиши ничего, кроме этого. Сцена должна продолжать предыдущий ход, если он есть в истории.'
  )
}

export const QUEST_START = 'Начни игру: придумай первую сцену и три варианта действия.'

export function turnMessage(option) {
  return 'Игрок выбрал: «' + option + '». Продолжи историю: новая сцена и три варианта действия.'
}

// Разбор ответа: сцена (строки до вариантов) и ровно три варианта «1. …», «2. …», «3. …» (или маркеры «-»).
// Нет сцены или меньше трёх вариантов — null: экран покажет ошибку и предложит повторить.
export function parseQuest(text) {
  const lines = String(text || '')
    .replace(/[*#`]/g, '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
  const scene = []
  const options = []
  let inOptions = false
  for (const line of lines) {
    const m = line.match(/^(?:\d[.)]|[-•])\s*(.+)$/)
    if (m) {
      inOptions = true
      const opt = m[1].trim()
      if (opt && options.length < 3) options.push(clip(opt, OPTION_MAX))
      continue
    }
    if (!inOptions) scene.push(line.replace(/^Сцена:\s*/i, ''))
  }
  const sceneText = scene.filter(Boolean).join(' ').trim()
  if (!sceneText || options.length < 3) return null
  return { scene: clip(sceneText, 600), options }
}

// Оставляем последние HISTORY_MAX сообщений: {role, content}. Чужие роли отбрасываем.
export function trimHistory(history, max = HISTORY_MAX) {
  const ok = (history || []).filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
  return ok.slice(-max)
}
