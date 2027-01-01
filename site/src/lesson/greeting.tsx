import { Column, component, createApp, Text } from '@kinyo/ui'

const Greeting = component(() => () => (
  <Column className="h-full items-center justify-center bg-white dark:bg-slate-950">
    <Text className="text-2xl font-semibold text-slate-900 dark:text-white">你好，Kinyo</Text>
  </Column>
))

const app = createApp()
app.render(<Greeting />)
