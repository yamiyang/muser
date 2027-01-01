import { Button, Column, Text, component, createApp, type Children } from '@kinyo/ui'

const app = createApp(document.querySelector<HTMLCanvasElement>('#reading')!, {
  width: 480,
  height: 220,
  frameCache: {
    overlay: document.querySelector<HTMLCanvasElement>('#preview')!,
    maxBytes: 12 * 1024 * 1024,
  },
})
const frames = app.frameCache!
const key = 'guide:content-v1:en'

function GuideLayout({ children }: { children: Children }) {
  return (
    <Column width={480} height={220} padding={24} gap={18}
      style={{ backgroundColor: '#fff' }}>
      <Text className="text-xl font-semibold">Component guide</Text>
      {children}
    </Column>
  )
}

const Guide = component(({ signal }) => {
  const saved = signal(false)
  return () => (
    <GuideLayout>
      <Button width={140} height={44} onClick={() => saved.update(value => !value)}>
        {saved.value ? 'Saved' : 'Save'}
      </Button>
    </GuideLayout>
  )
})

app.render(<Text>Open the guide to start.</Text>)

document.querySelector('#prepare')!.addEventListener('click', () => {
  void frames.prepare(key, () => (
    <GuideLayout>
      <Text width={140} height={44} className="text-center">Save</Text>
    </GuideLayout>
  ))
})
document.querySelector('#open')!.addEventListener('click', () => {
  void frames.render(key, () => <Guide />)
})
