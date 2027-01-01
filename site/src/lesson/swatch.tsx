import { component, createApp } from '@kinyo/ui'

const Swatch = component<{ color: string }>('layer', ({ node, props, signal }) => {
  const active = signal(false)
  const toggle = () => active.update(value => !value)
  node.addEventListener('click', toggle)
  return brush => {
    const { width, height } = node.config
    brush.rect([0, 0, width, height], { fillStyle: active.value ? props.color : '#94a3b8' })
  }
}, { width: 100, height: 40 })

const app = createApp(document.querySelector('canvas')!, { width: 180, height: 56 })
app.render(<Swatch color="#1d4ed8" />)
