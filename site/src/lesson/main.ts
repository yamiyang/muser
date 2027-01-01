import { column, createApp, scrollView, view } from '@kinyo/ui'
import { Demo } from './plain'

const app = createApp()
const label = navigator.language.startsWith('zh') ? '切换波形' : 'Change wave'

app.render(
  scrollView({ className: 'h-full bg-white dark:bg-slate-950' },
    column({ className: 'items-center p-4' },
      view({ className: 'w-full max-w-2xl' }, Demo({ label }))
    )
  )
)

window.addEventListener('pagehide', event => {
  if (!event.persisted) app.unmount()
})
