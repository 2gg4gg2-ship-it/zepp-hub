// Settings App: выполняется внутри Zepp App на телефоне.
// Значения хранятся в settingsStorage под ключом settingsKey и читаются Side Service.
// Секреты живут только здесь (на телефоне), в репозиторий не попадают.
// Формат детей Section — массив (E8): если экран не открывается, проверить сигнатуру Section в документации.
AppSettingsPage({
  state: {},
  build() {
    return Section({}, [
      TextInput({
        label: 'Worker URL',
        settingsKey: 'workerUrl',
        placeholder: 'https://<имя>.<аккаунт>.workers.dev',
      }),
      TextInput({
        label: 'Worker token',
        settingsKey: 'workerToken',
        placeholder: 'та же строка, что в wrangler secret',
      }),
      TextInput({
        label: 'Токен моста Termux',
        settingsKey: 'bridgeToken',
        placeholder: 'та же строка, что в скрипте моста (X-Bridge-Token)',
      }),
      TextInput({
        label: 'Токен Kairema',
        settingsKey: 'kairemaToken',
        placeholder: 'Kairema: Настройки, Часы, скопировать токен',
      }),
      TextInput({
        label: 'ID провайдера Kairema',
        settingsKey: 'kairemaProvider',
        placeholder: 'пусто = активный провайдер Kairema',
      }),
    ])
  },
})
