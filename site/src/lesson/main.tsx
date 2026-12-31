import { createApp } from 'muser-app'
import { Demo } from './demo'

const canvas = document.querySelector('canvas')!
const width = () => Math.min(640, innerWidth - 32)
const app = createApp(canvas, { width: width(), height: 258 })
const label = navigator.language.startsWith('zh') ? '切换波形' : 'Change wave'
app.render(<Demo label={label} />)

function resize() {
  app.resize(width(), 258, devicePixelRatio)
}
window.addEventListener('resize', resize)
window.addEventListener('pagehide', event => {
  if (event.persisted) return
  window.removeEventListener('resize', resize)
  app.unmount()
})
