import { component, createApp, Text } from 'muser-app'

const Timer = component(({ state, computed, onMount }) => {
  const seconds = state(0)
  const label = computed(() => seconds.value + ' s')

  onMount(() => {
    const id = setInterval(() => seconds.value++, 1000)
    return () => clearInterval(id)
  })

  return () => Text({ children: label.value })
})

const app = createApp(document.querySelector('canvas')!, {
  width: 280, height: 48
})
app.render(Timer())
window.addEventListener('pagehide', event => {
  if (!event.persisted) app.unmount()
})
