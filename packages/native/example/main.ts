import { createApp, component, row, column, text, button, textarea, scrollView } from '@kinyo/ui';

const en = new URLSearchParams(location.search).get('lang') === 'en';
const t = (zh: string, english: string) => (en ? english : zh);
const canvas = document.querySelector('canvas')!;
document.documentElement.lang = en ? 'en' : 'zh-CN';
document.title = 'Kinyo · ' + t('会话示例', 'Team chat');
canvas.setAttribute('aria-label', t('会话示例 · 本地演示', 'Team chat · Local demo'));

const Mark = component('canvas', () => ({ ctx }) => {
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
  {
    id: 1,
    mine: false,
    value: t('今天下午三点一起看设计稿，方便吗？', 'Free for a design review at three?'),
  },
  { id: 2, mine: true, value: t('可以。我会带上新的会话界面。', 'Yes! I’ll bring the new chat screen.') },
  {
    id: 3,
    mine: false,
    value: t(
      '加载历史记录的时候，能不能让我接着读刚才那句话？',
      'Can I load older messages without losing my place?'
    ),
  },
  {
    id: 4,
    mine: true,
    value: t(
      '试试右上角的「加载更早」。前面会多出 100 条消息，这句话还在原处。',
      'Tap “Load earlier” at the top. You’ll get 100 more messages above this one.'
    ),
  },
  { id: 5, mine: false, value: t('那就三点见！', 'Great, see you at three!') },
];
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
    text(mine ? t('我', 'You') : t('林舟', 'Lin Zhou'), {
      style: { fontSize: 12, lineHeight: 17, color: '#697793' },
    }),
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
const Composer = component<{ onSend: (value: string) => void }>(({ signal, ref }) => {
  const draft = signal('');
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
          label: t('消息', 'Message'),
          placeholder: t('写一条消息…', 'Write a message…'),
          value: draft.value,
          style: { flex: 1, height: 62 },
          onChange: (value) => {
            draft.value = value;
          },
          submitOnEnter: true,
          onSubmit: send,
        }),
        button(t('发送', 'Send'), {
          theme,
          disabled: !draft.value.trim(),
          onClick: send,
          style: { width: 74, height: 42 },
        })
      ),
      text(
        t(
          'Enter 发送　Shift + Enter 换行　仅本地演示',
          'Enter sends · Shift + Enter adds a line · Local only'
        ),
        {
          style: { fontSize: 12, color: '#65738c' },
        }
      )
    );
  };
});

const Chat = component(({ signal, ref }) => {
  const messages = signal(initial);
  const list = ref();
  function history() {
    const start = messages.value[0].id - 100;
    const archive = [
      t('这周的原型我已经放到共享空间了。', 'This week’s prototype is in the shared folder.'),
      t('收到，我来整理大家的反馈。', 'Got it. I’ll collect everyone’s feedback.'),
      t('好的，明天再看一遍。', 'Sounds good. Let’s take another look tomorrow.'),
    ];
    const older = Array.from({ length: 100 }, (_, i) => ({
      id: start + i,
      mine: i % 3 === 1,
      value: t('历史记录 ', 'Earlier #') + (1 - start - i) + ' · ' + archive[i % archive.length],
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
          text(t('设计小组', 'Design team'), { style: { fontSize: 17, fontWeight: 650 } }),
          text(messages.value.length + t(' 条消息', ' messages'), {
            style: { fontSize: 12, color: '#687997' },
          })
        ),
        button(t('加载更早', 'Load earlier'), {
          theme,
          variant: 'outline',
          onClick: history,
          style: { width: 104 },
        })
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
