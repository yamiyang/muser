import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Canvas, type Frame } from 'muser-react';
import { createWorker } from 'virtual:muser-worker';
import { Track } from './Track';
import './style.css';

const en = new URL(location.href).searchParams.get('lang') !== 'zh';
document.documentElement.lang = en ? 'en' : 'zh-CN';
const t = (zh: string, english: string) => (en ? english : zh);
const measure = () => Math.min(790, document.documentElement.clientWidth - 40);

function App() {
  const [width, setWidth] = useState(measure);
  const [worker, setWorker] = useState(true);
  const [cache, setCache] = useState(true);
  const [frame, setFrame] = useState<Frame>();
  const [reason, setReason] = useState('');
  useEffect(() => {
    const resize = () => setWidth(measure());
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);
  return (
    <>
      <header>
        <a href={'https://yamiyang.github.io/muser/?lang=' + (en ? 'en' : 'zh') + '#/docs/react'}>
          <i /> Muser
        </a>
        <small>REACT / 01</small>
      </header>
      <h1>{t('更新一列，重画了多少层？', 'What does one click repaint?')}</h1>
      <p>
        {t(
          '点击任意一列，再关闭缓存试一次。下方数字来自刚刚提交的组件树。',
          'Tap a column, then try it again with caching off. The counters reflect the last committed scene.'
        )}
      </p>
      <nav>
        <button aria-pressed={cache} onClick={() => setCache((c) => !c)}>
          {t('图层缓存', 'Layer cache')}
        </button>
        <button
          aria-pressed={worker}
          onClick={() => {
            setReason('');
            setWorker((w) => !w);
          }}
        >
          Worker
        </button>
        <output data-thread={frame?.thread}>
          {frame?.thread === 'main'
            ? t('主线程', 'Main thread')
            : frame
            ? 'Worker'
            : t('初始化中', 'Starting')}
        </output>
      </nav>
      <Canvas
        width={width}
        height={272}
        worker={worker ? createWorker : false}
        cache={cache}
        aria-label={t('十六列交互图层', 'Interactive 16-column mixer')}
        onFrame={setFrame}
        onFallback={setReason}
      >
        <Track width={width} english={en} />
      </Canvas>
      <section aria-live="polite">
        <div>
          {t('图层总数', 'Layers')}
          <strong id="layers">{frame?.nodes ?? '–'}</strong>
        </div>
        <div>
          {t('本次重绘', 'Repainted')}
          <strong id="painted">{frame?.paints ?? '–'}</strong>
        </div>
        <div>
          {t('缓存复用', 'Reused')}
          <strong id="reused">{frame?.reused ?? '–'}</strong>
        </div>
        <div>
          {t('布局与绘制', 'Layout + paint')}
          <strong>
            {frame?.renderMs.toFixed(2) ?? '–'}
            <small> ms</small>
          </strong>
        </div>
      </section>
      {reason && <p>{reason}</p>}
      <footer>
        {t(
          '计时不含 React 更新、跨线程通信和屏幕合成。',
          'Timing excludes React updates, messaging and presentation.'
        )}
      </footer>
    </>
  );
}
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
