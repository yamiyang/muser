import { component, type Computed } from '@kinyo/ui'

type WaveProps = { phase: Computed<number> }

export const Wave = component<WaveProps>('canvas', () => {
  return function render({ ctx, width, height, props }) {
    const phase = props.phase.value
    ctx.fillStyle = '#163fff'
    ctx.fillRect(0, 0, width, height)

    for (let i = 0; i < 32; i++) {
      const t = i / 31
      ctx.beginPath()
      for (let x = 0; x <= width; x += 2) {
        const u = x / width
        const angle = 6.28 * (u + 0.36 * t) + phase
        const wave = Math.sin(angle) * (0.23 + 0.1 * t)
        const y = height * (0.38 + 0.24 * t + wave)
        ctx.lineTo(x, y)
      }
      ctx.strokeStyle = 'rgba(255,255,255,' + (0.26 + 0.74 * t) + ')'
      ctx.stroke()
    }
  }
})
