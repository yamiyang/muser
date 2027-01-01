/** @jsxImportSource @kinyo/ui */
import { createApp, component, Column, Row, Text, Button, type LocalPointer } from '@kinyo/ui';
import { Graph, handleAt, position, type Curve } from './curve';

const en = new URLSearchParams(location.search).get('lang') === 'en';
const t = (zh: string, english: string) => (en ? english : zh);
const canvas = document.querySelector('canvas')!;
document.documentElement.lang = en ? 'en' : 'zh-CN';
document.title = 'Kinyo · ' + t('缓动曲线', 'Easing curve');
canvas.setAttribute('aria-label', t('缓动曲线 · 本地演示', 'Easing curve · Local demo'));

const initial: Curve = [0.64, 0.08, 0.36, 0.92];
const presets: [string, Curve][] = [
  [t('匀速', 'Linear'), [0.25, 0.25, 0.75, 0.75]],
  [t('加速', 'Ease in'), [0.45, 0.03, 0.8, 0.45]],
  [t('减速', 'Ease out'), [0.2, 0.55, 0.55, 0.97]],
];
const theme = {
  accent: '#2448DC',
  hover: '#1839BC',
  text: '#192C58',
  border: '#D4DDED',
  soft: '#E7EEFF',
  font: '600 14pr system-ui',
  appearance: 'web' as const,
};

const Editor = component(({ signal, computed, onMount }) => {
  const curve = signal<Curve>(initial);
  const time = signal(0.4);
  const css = computed(() => 'cubic-bezier(' + curve.value.map((n) => n.toFixed(2)).join(', ') + ')');
  let frame = 0;
  let drag: { pointerId: number; handle?: number } | undefined;

  function play(next?: Curve) {
    cancelAnimationFrame(frame);
    if (next) curve.value = next;
    const start = performance.now();
    function tick(now: number) {
      time.value = Math.max(0, Math.min(1, (now - start) / 1000));
      if (time.value < 1) frame = requestAnimationFrame(tick);
    }
    tick(start);
  }
  onMount(() => () => cancelAnimationFrame(frame));

  function move(e: LocalPointer) {
    if (drag?.pointerId !== e.pointerId) return;
    const { x, y } = position(e);
    const [x1, y1, x2, y2] = curve.value;
    if (drag.handle === 0) curve.value = [x, y, x2, y2];
    else if (drag.handle === 2) curve.value = [x1, y1, x, y];
    else time.value = x;
  }
  function release(e: LocalPointer) {
    if (drag?.pointerId === e.pointerId) drag = undefined;
  }

  // Pass signals through JSX. Only Graph reads their values during a drag.
  return () => (
    <Column flex={1} padding={16} gap={12} backgroundColor="#FFFFFF">
      <Row height={52} alignItems="center" gap={8}>
        <Column flex={1}>
          <Text fontSize={11} lineHeight={16} fontWeight={700} color="#2448DC">
            MOTMOT / MOTION
          </Text>
          <Text fontSize={23} lineHeight={32} fontWeight={700}>
            {t('缓动曲线', 'Easing')}
          </Text>
        </Column>
        <Button testId="reset" theme={theme} variant="outline" width={70} onClick={() => play(initial)}>
          {t('重置', 'Reset')}
        </Button>
        <Button testId="play" theme={theme} width={76} onClick={() => play()}>
          {t('播放', 'Play')}
        </Button>
      </Row>
      <Graph
        testId="graph"
        flex={1}
        curve={curve}
        time={time}
        css={css}
        onPointerDown={(e) => {
          if (drag) return;
          cancelAnimationFrame(frame);
          drag = { pointerId: e.pointerId, handle: handleAt(curve.value, e) };
          if (drag.handle === undefined) move(e);
        }}
        onPointerMove={move}
        onPointerUp={release}
        onPointerCancel={release}
      />
      <Row height={42} gap={8}>
        {presets.map(([name, values]) => (
          <Button key={name} theme={theme} variant="outline" flex={1} onClick={() => play(values)}>
            {name}
          </Button>
        ))}
      </Row>
      <Text fontSize={13} lineHeight={20} color="#586987">
        {t('拖动青色圆点调节曲线，轻点图表预览进度。', 'Drag the dots to edit. Tap the graph to preview.')}
      </Text>
    </Column>
  );
});

const width = () => Math.min(820, innerWidth);
const height = () => Math.min(780, innerHeight);
const app = createApp(canvas, { width: width(), height: height() });
app.render(<Editor />);
function resize() {
  app.resize(width(), height(), devicePixelRatio);
}
window.addEventListener('resize', resize);
window.addEventListener('pagehide', (e) => {
  if (e.persisted) return;
  window.removeEventListener('resize', resize);
  app.unmount();
});
