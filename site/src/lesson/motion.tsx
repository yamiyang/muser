import { component, createApp } from '@kinyo/ui'

const Pulse = component('canvas', ({ signal, onMount }) => {
  const radius = signal(10)
  onMount(() => {
    const media = matchMedia('(prefers-reduced-motion: reduce)')
    const start = performance.now()
    let frame: number
    function tick(now: number) {
      radius.value = media.matches ? 10 : 10 + 4 * Math.sin((now - start) / 200)
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  })
  return ({ ctx }) => {
    ctx.beginPath()
    ctx.arc(24, 24, radius.value, 0, Math.PI * 2)
    ctx.fillStyle = '#1d4ed8'
    ctx.fill()
  }
})

const app = createApp(document.querySelector('canvas')!, { width: 128, height: 48 })
app.render(<Pulse width={48} height={48} />)
