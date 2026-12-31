import { Button, Column, component } from 'muser-app'
import { Wave } from './curve'

type Props = { label: string }

export const Demo = component<Props>(({ state }) => {
  const phase = state(0)
  const next = () => phase.update(v => v + 1)

  return ({ label }) => Column({
    gap: 12,
    children: [
      Wave({ height: 204, phase, onClick: next }),
      Button({
        height: 42, onClick: next, children: label,
        theme: { accent: '#163fff', hover: '#1033d8', appearance: 'web' }
      })
    ]
  })
})
