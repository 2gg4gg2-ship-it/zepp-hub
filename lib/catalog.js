// Каталог утилит: список встроенных модулей. Чистые данные, проверяются в Node (tests/catalog.test.mjs).
// icon — имя из assets/icons/ (белый PNG 28 px, путь собирает страница через iconPath).
// page — страница Zepp OS. Все пункты готовы: заглушек «Скоро» в каталоге нет.
export const CATALOG = [
  { id: 'dictaphone', title: 'Умный диктофон', snip: 'Запись, конспект от ИИ', icon: 'note', page: 'page/dictaphone', ready: true },
  { id: 'remote', title: 'Пульт iQOO', snip: 'Буфер, заряд, фонарик', icon: 'phone', page: 'page/remote', ready: true },
  { id: 'digest', title: 'Утренний дайджест', snip: 'Погода и курс НБУ', icon: 'sun', page: 'page/digest', ready: true },
  { id: 'shazam', title: 'Карманный Shazam', snip: 'Трек по звуку рядом', icon: 'waves', page: 'page/shazam', ready: true },
  { id: 'quest', title: 'AI-квест', snip: 'Жанр, сцена, три выбора', icon: 'scroll', page: 'page/quest', ready: true },
  { id: 'games', title: 'Офлайн-игры', snip: '2048 и Сапёр, без сети', icon: 'gamepad', page: 'page/games', ready: true },
]

export function catalogIconPath(name) {
  return 'icons/' + name + '-w28.png'
}
