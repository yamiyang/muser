import { createApp, Text } from '@kinyo/ui'

const canvas = document.querySelector<HTMLCanvasElement>('#preview')
if (!canvas) throw new Error('Missing #preview canvas')

const app = createApp(canvas, { autoResize: true })
app.render(<Text>Kinyo</Text>)
