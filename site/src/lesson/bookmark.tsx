import { component, Pressable, Text, style } from '@kinyo/ui'

type Labels = { save: string, saved: string }

export const Bookmark = component<Labels>(({ signal }) => {
  const marked = signal(false)
  const toggle = () => marked.update(value => !value)

  return ({ save, saved }) => {
    const label = marked.value ? saved : save
    const colors = marked.value
      ? 'bg-blue-600 text-white'
      : 'bg-blue-100 text-blue-800'

    return (
      <Pressable label={label} onClick={toggle}
        className={'h-14 rounded-xl py-4 ' + colors}>
        <Text style={style('text-center text-base/6 font-semibold')}>
          {label}
        </Text>
      </Pressable>
    )
  }
})
