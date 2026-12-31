import { createApp } from 'muser-app'
import { Pair } from './counters'

const app = createApp(document.querySelector('canvas')!, {
  width: 280, height: 96
})
app.render(<Pair swap="A ⇄ B" />)
