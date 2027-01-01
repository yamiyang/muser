import { Column, createApp } from '@kinyo/ui'
import { Bookmark } from './bookmark'

const app = createApp()
const zh = navigator.language.startsWith('zh')

app.render(
  <Column className="h-full items-center justify-center bg-white p-4 dark:bg-slate-950">
    <Bookmark save={zh ? '收藏' : 'Save'} saved={zh ? '已收藏' : 'Saved'} />
  </Column>
)

window.addEventListener('pagehide', event => {
  if (!event.persisted) app.unmount()
})
