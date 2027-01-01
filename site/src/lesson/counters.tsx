import { component, Button, Column, Row } from '@kinyo/ui'

const Counter = component<{ name: string }>(({ signal }) => {
  const clicks = signal(0)
  const add = () => clicks.update(n => n + 1)

  return ({ name }) => (
    <Button flex={1} variant="outline" onClick={add}>
      {name} · {clicks.value}
    </Button>
  )
})

export const Pair = component<{ swap: string }>(({ signal }) => {
  const reverse = signal(false)
  const flip = () => reverse.update(value => !value)

  return ({ swap }) => {
    const a = <Counter key="a" name="A" />
    const b = Counter({ key: 'b', name: 'B' })
    return (
      <Column gap={12}>
        <Row height={42} gap={12}>
          {reverse.value ? [b, a] : [a, b]}
        </Row>
        <Button height={42} onClick={flip}
          theme={{ accent: '#163fff', hover: '#1033d8', appearance: 'web' }}>
          {swap}
        </Button>
      </Column>
    )
  }
})
