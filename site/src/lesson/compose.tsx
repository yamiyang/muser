import { component, createApp, Row } from '@kinyo/ui'

const Dot = component<{ color: string }>('layer', ({ props }) => brush => {
  brush.circle([10, 10, 9], { fillStyle: props.color })
}, { width: 20, height: 20 })

const Pair = component(() => () => (
  <Row gap={16}>
    <Dot key="blue" color="#1d4ed8" />
    <Dot key="red" color="#ef581e" />
  </Row>
))

const app = createApp(document.querySelector('canvas')!, { width: 128, height: 48 })
app.render(<Pair />)
