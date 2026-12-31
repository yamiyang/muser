import { createApp, component, painter, row, column, text, button, textarea, scrollView } from 'muser-app';

const Mark = painter(() => ({ ctx }) => {
  ctx.fillStyle = '#2145eb';
  ctx.beginPath();
  ctx.roundRect(0, 0, 42, 42, 12);
  ctx.fill();
  ctx.fillStyle = '#fff';
  for (const x of [7, 15, 23]) {
    ctx.beginPath();
    ctx.moveTo(x, 29);
    ctx.lineTo(x + 5, 13);
    ctx.lineTo(x + 11, 13);
    ctx.lineTo(x + 6, 29);
    ctx.fill();
  }
});

type Message = { id: number; mine: boolean; value: string };
const initial: Message[] = [
  { id: 1, mine: false, value: '我们把今天的设计评审放在下午三点，方便吗？' },
  { id: 2, mine: true, value: '可以。我会带上新的会话界面。' },
  { id: 3, mine: false, value: '记得试试向上加载历史记录。读到一半时，最怕新消息把页面推回底部。' },
  { id: 4, mine: true, value: '已经试过了。现在点右上角加载更早的消息，正在读的这句话会留在原处。' },
  { id: 5, mine: false, value: '那就三点见！' },
];
const canvas = document.querySelector('canvas')!;
const app = createApp(canvas, { width: Math.min(760, innerWidth), height: innerHeight });
const theme = {
  accent: '#2145eb',
  hover: '#1836c6',
  text: '#172042',
  border: '#dce2ed',
  font: '500 15pr system-ui',
  appearance: 'web' as const,
};
function bubble({ id, mine, value }: Message) {
  const align = mine ? 'end' : 'start';
  return column(
    { key: id, style: { alignSelf: align, alignItems: align, maxWidth: '84%', gap: 5 } },
    text(mine ? '我' : '林舟', { style: { fontSize: 12, lineHeight: 17, color: '#697793' } }),
    text(value, {
      selectable: true,
      style: {
        backgroundColor: mine ? '#2145eb' : '#ffffff',
        borderRadius: 14,
        color: mine ? '#fff' : '#182240',
        padding: 13,
        paddingTop: 10,
        paddingBottom: 10,
        fontSize: 15,
        lineHeight: 23,
      },
    })
  );
}

// A keystroke only subscribes the composer. History can grow independently.
const Composer = component<{ onSend: (value: string) => void }>(({ state, ref }) => {
  const draft = state('');
  const editor = ref();
  return ({ onSend }) => {
    function send() {
      if (!draft.value.trim()) return;
      onSend(draft.value);
      draft.value = '';
      editor.current?.focus();
    }
    return column(
      { style: { padding: 16, gap: 9 } },
      row(
        { style: { gap: 12, alignItems: 'center' } },
        textarea({
          ref: editor,
          theme,
          label: '消息',
          placeholder: '写一条消息…',
          value: draft.value,
          style: { flex: 1, height: 62 },
          onChange: (value) => {
            draft.value = value;
          },
          submitOnEnter: true,
          onSubmit: send,
        }),
        button('发送', {
          theme,
          disabled: !draft.value.trim(),
          onClick: send,
          style: { width: 74, height: 42 },
        })
      ),
      text('Enter 发送　Shift + Enter 换行　仅本地演示', { style: { fontSize: 12, color: '#65738c' } })
    );
  };
});

const Chat = component(({ state, ref }) => {
  const messages = state(initial);
  const list = ref();
  function history() {
    const start = messages.value[0].id - 100;
    const older = Array.from({ length: 100 }, (_, i) => ({
      id: start + i,
      mine: i % 3 === 1,
      value:
        '历史记录 ' +
        (1 - start - i) +
        '　' +
        ['这周的原型我已经放到共享空间了。', '收到，我来整理大家的反馈。', '好的，明天再看一遍。'][i % 3],
    }));

    messages.value = [...older, ...messages.value];
  }
  function send(value: string) {
    messages.update((all) => [...all, { id: all[all.length - 1].id + 1, mine: true, value }]);
    void app.flush().then(() => list.current?.scrollToEnd());
  }
  return () =>
    column(
      { style: { flex: 1, backgroundColor: '#fff' } },
      row(
        { style: { height: 80, padding: 18, gap: 12, alignItems: 'center' } },
        Mark({ width: 42, height: 42 }),
        column(
          { style: { flex: 1, gap: 1 } },
          text('设计小组', { style: { fontSize: 17, fontWeight: 650 } }),
          text('Muser  /  ' + messages.value.length + ' 条消息', {
            style: { fontSize: 12, color: '#687997' },
          })
        ),
        button('加载更早', { theme, variant: 'outline', onClick: history, style: { width: 104 } })
      ),
      scrollView(
        {
          ref: list,
          maintainVisibleContentPosition: true,
          followEnd: 32,
          style: { flex: 1, padding: 20, gap: 15, backgroundColor: '#f1f4fa' },
        },
        ...messages.value.map(bubble)
      ),

      Composer({ onSend: send })
    );
});

app.render(Chat());
function resize() {
  app.resize(Math.min(760, innerWidth), innerHeight, devicePixelRatio);
}
window.addEventListener('resize', resize);
window.addEventListener('pagehide', (event) => {
  if (event.persisted) return;
  window.removeEventListener('resize', resize);
  app.unmount();
});
