// Settings App: runs inside the Zepp App on the phone.
// Values are stored in settingsStorage under settingsKey and read by Side Service.
// Secrets live only here (on the phone), never in the repository.
// ⚠ Unverified: Section(props, ...children) signature. If the build or the settings
// screen fails, check the Settings App docs for the children format (record in E8).
AppSettingsPage({
  state: {},
  build() {
    return Section(
      {},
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
      })
    )
  },
})
