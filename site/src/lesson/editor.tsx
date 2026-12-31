import { component, createApp, Column, Input, Text } from 'muser-app'

const Editor = component(({ state, ref, onMount }) => {
  const draft = state('')
  const field = ref()
  onMount(() => { field.current?.focus() })

  return () => (
    <Column gap={12}>
      <Input ref={field} value={draft.value}
        onChange={value => { draft.value = value }} />
      <Text selectable>{draft.value}</Text>
    </Column>
  )
})

const app = createApp(document.querySelector('canvas')!, {
  width: 280, height: 120
})
app.render(<Editor />)
