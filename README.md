# Zepp Hub — Stage 0 (тест-стенд)

Минимальный проект, чтобы проверить на **Amazfit Active Max** то, от чего зависит
вся архитектура:

1. Кириллица (укр./рус.) в системном шрифте.
2. Системная клавиатура и голосовой ввод.
3. Запись OPUS на часах и воспроизведение.
4. Связь часы -> телефон (Side Service) -> Cloudflare Worker через ZML.
5. Настройки (URL Worker и токен) в Zepp App.

Полная спецификация и критерии — `docs/ARCHITECTURE.md`, раздел 13.
Результаты записываете в `docs/STAGE0_RESULTS.md`.

---

## Что нужно проверить первым

Часть API взята из документации Zepp OS и вторичных источников и **на устройстве
не проверена**. Ниже — места, которые могут не сработать при сборке. Ошибка сборки
или текст ошибки на часах — тоже результат Этапа 0, его стоит записать.

| Место | Что проверить |
|-------|---------------|
| `app.json` -> `targets.active-max`, `platforms[].deviceSource` | Имя target и ID для Active Max. Если `zeus build` ругается, возьмите значения из списка устройств в Zepp Console. |
| `app.json` -> `app.appId` | Сейчас `1234567` — заглушка. Замените на свой appId из Zepp Console. |
| `app.json` -> `permissions` | Пусто. Если запись OPUS падает с ошибкой разрешения, нужный код разрешения уточнить в документации Zepp и добавить сюда. |
| `app.json` -> `icon` | `icon.png` — заглушка 128×128 в корне проекта. |
| `app-side/index.js` -> `readSetting()` | Предполагается глобал `settings.settingsStorage`. Если Worker-тесты пишут «Не заданы…», чтение не сработало. |
| `setting/index.js` -> `Section(...)` | Предполагается `Section({}, child, child)`. |
| `page/keyboard.js` -> `keyboard`, `inputType` из `@zos/ui` | Переписан на документированный объект `keyboard` (версия 0.3). Результат голоса в документации не описан: E2b покажет, что читается через кнопку «Прочитать» (`getTextContext` / `getBuffer`). Если сборка ругается на импорт `inputType`, см. ARCHITECTURE, раздел 5.6. |
| `page/record.js` -> `player.source`, `start()` | Имена методов плеера не подтверждены. Ошибка выводится на экран. |
| `backend/src/worker.js` -> `WHISPER_MODEL` | Имя модели и формат входа (OPUS или WAV) — проверка E6. |

---

## Шаг 1. Что нужно заранее

- Аккаунт Zepp (для Zepp Developer Console, там берётся `appId`).
- Аккаунт Cloudflare (бесплатный план).
- Codespaces или любая среда с Node.js 22.
- Zepp App на телефоне (iQOO), часы Amazfit Active Max.
- Второй телефон (RedMagic) — только если нужен для сканирования QR при установке.

## Шаг 2. Репозиторий

1. Создайте приватный репозиторий `zepp-hub` на GitHub (Private, без README, .gitignore и license).
2. Add file -> Create new file: имя `.github/workflows/unpack-zip.yml`, вставьте содержимое файла из архива и нажмите Commit.
   Этот шаг делается один раз, потому что workflow должен существовать до загрузки архива.
3. Settings -> Actions -> General -> Workflow permissions -> **Read and write** -> Save.
4. Add file -> Upload files: загрузите `zepp-hub-stage0.zip` и нажмите Commit.
5. Вкладка Actions -> «Unpack project zip» должна стать зелёной. Архив распакуется в корень репозитория, zip удалится.

Дальше обновления делаются так же: загружаете новый zip, workflow распаковывает его сам.
Файлы `.gitignore` уже исключают секреты и `node_modules/`.

## Шаг 3. Codespaces: зависимости и zeus

```bash
npm install
npm install -g @zeppos/zeus-cli
zeus login
```

`zeus login` — интерактивный вход в аккаунт Zepp Developer.

## Шаг 4. appId

Откройте `app.json`, замените `"appId": 1234567` на свой appId из Zepp Console.

## Шаг 5. Cloudflare Worker

```bash
cd backend
npx wrangler login          # или: export CLOUDFLARE_API_TOKEN=...
npx wrangler deploy
npx wrangler secret put TOKEN    # придумайте длинную случайную строку, запомните её
cd ..
```

Адрес Worker будет вида `https://zepp-hub-worker.<аккаунт>.workers.dev`.

Локальная проверка без деплоя:
```bash
cp backend/.dev.vars.example backend/.dev.vars   # впишите свой TOKEN
cd backend && npx wrangler dev
```

Проверка Worker с компьютера (замените значения):
```bash
curl https://<ваш-worker>/health
curl -H "Authorization: Bearer <TOKEN>" "https://<ваш-worker>/echo?size=16"
```

## Шаг 6. Сборка и установка на часы

```bash
zeus build      # создаст файл в dist/ (.zab) — для ручной установки
zeus preview    # выдаст QR-код для установки в режиме разработчика
```

Режим разработчика в Zepp App: Профиль -> Настройки -> О приложении -> 7 раз нажмите
на логотип Zepp. Затем Профиль -> часы -> Режим разработчика -> сканируйте QR.
QR-код со временем истекает — при необходимости запустите `zeus preview` заново.

## Шаг 7. Настройки на телефоне

В Zepp App откройте страницу приложения на часах -> настройки приложения:
- **Worker URL** — адрес из шага 5;
- **Worker token** — та же строка, что в `wrangler secret put TOKEN`.

## Шаг 8. Тесты на часах

Меню из четырёх пунктов:
1. **Кириллица** — читаемость строк при 24/28/32 px.
2. **Клавиатура/голос** — CHAR (есть ли кириллица) и VOICE (что распознаётся).
3. **Запись OPUS** — REC 5 с, затем PLAY.
4. **ZML + Worker** — PING, Worker ping, ECHO и Worker echo 16К/64К.

Все результаты записывайте в `docs/STAGE0_RESULTS.md`. Для E7 (Side Service в фоне)
сверните Zepp App, заблокируйте экран и повторите PING через 10 / 30 / 60 минут.

---

## Что не входит в этот пакет

- Передача OPUS с часов на телефон (E4) — сделаем после результатов E3, выбрав
  между `TransferFile` и base64-чанками через ZML.
- Реальный AI-чат, текстовый браузер, Telegram — это Этапы 1–3.
- Хранилище `data://` с проверкой квоты (E10) — следующий шаг.

## Безопасность

- Не коммитьте `.dev.vars`, токены, appId с приватными данными.
- Токен Worker хранится в `wrangler secret` и в настройках Zepp App на телефоне.
- Личный аккаунт Telegram в проект не подключается (см. ARCHITECTURE).
