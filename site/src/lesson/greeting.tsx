import { component, createApp, Text } from '@kinyo/ui'

const Greeting = component(() => () => <Text>你好，Kinyo</Text>)
const canvas = document.querySelector('canvas')!
const app = createApp(canvas, { width: 320, height: 56 })
app.render(<Greeting />)
