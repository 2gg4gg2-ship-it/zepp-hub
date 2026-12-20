import { BaseApp } from '@zeppos/zml/base-app'

// App-level lifecycle. Keep it empty on purpose: Stage-0 only checks behaviour.
App(
  BaseApp({
    globalData: {},
    onCreate(options) {
      console.log('[hub-test] app create')
    },
    onDestroy(options) {
      console.log('[hub-test] app destroy')
    },
  })
)
