import { Column, createApp, ScrollView, View } from '@kinyo/ui'
import { Demo } from './demo'

const app = createApp()
const label = navigator.language.startsWith('zh') ? '切换波形' : 'Change wave'

app.render(
  <ScrollView className="h-full bg-white dark:bg-slate-950">
    <Column className="items-center p-4">
      <View className="w-full max-w-2xl"><Demo label={label} /></View>
    </Column>
  </ScrollView>
)

window.addEventListener('pagehide', event => {
  if (!event.persisted) app.unmount()
})
