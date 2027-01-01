import { createApp } from '@kinyo/ui'
import { Bookmark } from './bookmark'

const canvas = document.querySelector('canvas')!
const app = createApp(canvas, { width: 280, height: 56 })
const zh = navigator.language.startsWith('zh')

app.render(<Bookmark save={zh ? '收藏' : 'Save'}
  saved={zh ? '已收藏' : 'Saved'} />)

window.addEventListener('pagehide', event => {
  if (!event.persisted) app.unmount()
})
