import { Button, Column, component, createApp, Row, Text, View } from '@kinyo/ui'

const Counter = component<{ name: string }>(({ signal, computed }) => {
  const count = signal(0)
  const doubled = computed(() => count.value * 2)
  const hovered = signal(false)

  return ({ name }) => (
    <View className="rounded-xl p-4 bg-slate-100" onHoverChange={v => { hovered.value = v }}>
      <Column gap={8}>
        <Text>{name}: {count.value} × 2 = {doubled.value}</Text>
        <Row gap={8}>
          <Button testId={`increment-${name}`} onClick={() => count.update(n => n + 1)}>+1</Button>
          <Button onClick={() => { count.value = 0 }}>Reset</Button>
        </Row>
        <Text>{hovered.value ? 'Pointer inside' : 'Ready'}</Text>
      </Column>
    </View>
  )
})

const app = createApp(document.querySelector('canvas')!, { width: 360, height: 280 })
app.render(
  <Column gap={8}>
    <Counter key="a" name="A" />
    <Counter key="b" name="B" />
  </Column>
)
