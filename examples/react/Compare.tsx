import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createRoot as domRoot } from 'react-dom/client';
import { createRoot as canvasRoot, Text, View, type Frame } from 'muser-react';
import { createWorker } from 'virtual:muser-worker';
import './compare.css';

const en = new URL(location.href).searchParams.get('lang') !== 'zh';
const t = (zh: string, english: string) => (en ? english : zh);
const rows = 12,
  cols = 20,
  count = rows * cols,
  width = 600,
  height = 312;
const gridStyle = { width, height: 26, flexDirection: 'row' as const };
const labelStyle = {
  width: 28,
  height: 24,
  marginRight: 2,
  borderRadius: 3,
  fontSize: 12,
  fontFamily: 'monospace',
  textAlign: 'center' as const,
};

const gray = ['#30312f', '#373835', '#41423f', '#494a46'];
const ember = ['#bd471b', '#de4c15', '#f45b1d', '#fe702f', '#ff8641', '#ff9e58'];
// A slow colour sweep through the three Muser stripes. Only changed cells advance.
const Tile = memo(function Tile({ dom, index, version }: { dom: boolean; index: number; version: number }) {
  const row = Math.floor(index / cols);
  const x = (index % cols) + Math.floor(row / 3);
  const mark = row >= 2 && row < 10 && x >= 6 && x < 17 && x % 4 !== 1;
  const wave = 0.5 + 0.5 * Math.sin((version + (index % cols) * 3 + row) * 0.09);
  const backgroundColor = mark
    ? ember[Math.round(wave * 5)]
    : version === 0
    ? gray[(index * 7 + row * 3) % 2]
    : gray[Math.round(wave * 3)];
  const style = { ...labelStyle, backgroundColor, color: mark ? '#ffffff' : version ? '#d5d7ce' : '#999c93' };
  const value = String((index + version) % 100).padStart(2, '0');
  if (dom) return <span style={{ ...style, lineHeight: '24px' }}>{value}</span>;
  return <Text style={{ ...style, lineHeight: 24 }}>{value}</Text>;
});

function Grid({ dom, values, commit }: { dom: boolean; values: number[]; commit?: () => void }) {
  useLayoutEffect(() => {
    commit?.();
  }, [commit]);
  const Row = dom ? 'div' : View;
  return Array.from({ length: rows }, (_, row) => (
    <Row key={row} style={dom ? { ...gridStyle, display: 'flex' } : gridStyle}>
      {Array.from({ length: cols }, (_, col) => {
        const index = row * cols + col;
        return <Tile key={index} dom={dom} index={index} version={values[index]} />;
      })}
    </Row>
  ));
}

type Settings = { cache: boolean; worker: boolean; load: number };
type Stats = { step: number; dom: number[]; canvas: number[]; frame?: Frame; error?: boolean };
const empty = (): Stats => ({ step: 0, dom: [], canvas: [] });

// Two independent roots. Submit exactly the same array to each, in alternating
// order, never allowing update N+1 to overtake either half of update N.
function session(
  domHost: HTMLElement,
  canvasHost: HTMLElement,
  conf: Settings,
  report: (stats: Stats) => void
) {
  let live = true,
    ready = false,
    busy = false,
    running = false,
    raf = 0,
    lastReport = 0;
  const history = empty();
  const elements = document.createElement('div');
  const canvas = document.createElement('canvas');
  elements.dataset.race = 'dom';
  canvas.dataset.race = 'muser';
  elements.style.width = width + 'px';
  elements.style.height = height + 'px';
  domHost.replaceChildren(elements);
  canvasHost.replaceChildren(canvas);
  const scale = () => {
    for (const [node, host] of [
      [elements, domHost],
      [canvas, canvasHost],
    ] as const)
      node.style.transform = 'scale(' + host.clientWidth / width + ')';
  };
  scale();
  const observer = new ResizeObserver(scale);
  observer.observe(domHost);
  observer.observe(canvasHost);
  let values = Array<number>(count).fill(0);
  let resolveCanvas: (f: Frame) => void;
  const fail = () => {
    if (live) {
      live = false;
      report({ ...empty(), error: true });
    }
  };
  const native = domRoot(elements, { onUncaughtError: fail });
  const muser = canvasRoot(canvas, {
    width,
    height,
    pixelRatio: 1,
    worker: conf.worker ? createWorker : false,
    cache: conf.cache,
    onFrame: (frame) => resolveCanvas(frame),
    onError: fail,
  });
  function sendDOM() {
    return new Promise<number>((done) => {
      const commit = () => {
        // Flush any pending style and layout work before ending the DOM sample.
        elements.getBoundingClientRect();
        done(performance.now() - start);
      };
      const start = performance.now();
      native.render(<Grid dom values={values} commit={commit} />);
    });
  }
  function sendCanvas() {
    return new Promise<number>((done) => {
      resolveCanvas = (frame) => {
        const ms = performance.now() - start;
        history.frame = frame;
        done(ms);
      };
      const start = performance.now();
      muser.render(<Grid dom={false} values={values} />);
    });
  }
  function publish() {
    lastReport = performance.now();
    report({ ...history, dom: history.dom.slice(), canvas: history.canvas.slice() });
  }
  function schedule() {
    if (live && ready && running && !busy && !raf) {
      raf = requestAnimationFrame(() => {
        raf = 0;
        void tick();
      });
    }
  }
  async function tick(initial = false) {
    if (!live || busy || (!ready && !initial)) return;
    busy = true;
    const n = history.step;
    if (!initial) {
      values = values.slice();
      for (let i = 0; i < conf.load; i++) {
        values[((n * conf.load + i) * 73) % count]++;
      }
    }
    const first = n % 2 === 0 ? sendDOM : sendCanvas;
    const second = n % 2 === 0 ? sendCanvas : sendDOM;
    const a = await first();
    if (!live) return;
    const b = await second();
    if (!live) return;
    ready = true;
    busy = false;
    if (!initial) {
      history.step++;
      history.dom.push(n % 2 === 0 ? a : b);
      history.canvas.push(n % 2 === 0 ? b : a);
      if (history.dom.length > 120) {
        history.dom.shift();
        history.canvas.shift();
      }
    }
    if (initial || !running || performance.now() - lastReport > 160) publish();
    schedule();
  }
  // Defer mounting past StrictMode's provisional effect.
  queueMicrotask(() => {
    if (live) void tick(true);
  });
  return {
    step: () => {
      if (!running) void tick();
    },
    play(value: boolean) {
      running = value;
      if (!value) {
        cancelAnimationFrame(raf);
        raf = 0;
        if (live && ready && !busy) publish();
      } else schedule();
    },
    close() {
      live = false;
      cancelAnimationFrame(raf);
      observer.disconnect();
      queueMicrotask(() => {
        native.unmount();
        muser.unmount();
      });
    },
  };
}

function percentile(samples: number[], p: number) {
  const sorted = samples.slice().sort((a, b) => a - b);
  return sorted[Math.ceil(sorted.length * p) - 1] ?? 0;
}
function Latency({ samples, limit, id }: { samples: number[]; limit: number; id: string }) {
  const stat = (p: number) => (samples.length ? percentile(samples, p).toFixed(2) : '–');
  const path = samples
    .map(
      (v, i) => (i ? 'L' : 'M') + (i + 120 - samples.length) * 3 + ' ' + (48 - Math.min(1, v / limit) * 46)
    )
    .join(' ');
  return (
    <div className="readout">
      <div>
        <small>{t('中位数', 'Median')}</small>
        <b id={'race-' + id + '-ms'}>
          {stat(0.5)} <em>ms</em>
        </b>
      </div>
      <div>
        <small>P95</small>
        <b>
          {stat(0.95)} <em>ms</em>
        </b>
      </div>
      <svg aria-hidden="true" viewBox="0 0 360 50" preserveAspectRatio="none">
        <path d="M0 48H360 M0 24H360 M0 2H360" fill="none" stroke="#deded8" strokeDasharray="3 5" />
        <path
          d={path}
          stroke="currentColor"
          fill="none"
          strokeWidth="1.7"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
    </div>
  );
}

export default function Compare() {
  const [running, setRunning] = useState(() => !matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [options, setOptions] = useState<Settings>({ cache: true, worker: false, load: 1 });
  const [stats, setStats] = useState<Stats>(empty);
  const domHost = useRef<HTMLDivElement>(null),
    canvasHost = useRef<HTMLDivElement>(null);
  const trial = useRef<ReturnType<typeof session> | null>(null);
  useEffect(() => {
    document.title = 'React DOM × Muser · ' + t('同屏对比', 'Live comparison');
    document.documentElement.lang = en ? 'en' : 'zh-CN';
  }, []);
  useLayoutEffect(() => {
    setStats(empty());
    const current = session(domHost.current!, canvasHost.current!, options, setStats);
    trial.current = current;
    return () => {
      current.close();
      trial.current = null;
    };
  }, [options]);
  useEffect(() => {
    trial.current?.play(running);
  }, [running, options]);
  const { frame } = stats;
  const limit = Math.max(0.1, percentile(stats.dom, 0.95) * 1.3, percentile(stats.canvas, 0.95) * 1.3);
  const change = (patch: Partial<Settings>) => setOptions({ ...options, ...patch });
  return (
    <div className="compare-shell">
      <header>
        <a href={'https://yamiyang.github.io/muser/?lang=' + (en ? 'en' : 'zh') + '#/docs/react'}>
          <i />
          Muser
        </a>
        <a href={'./?compare=1&lang=' + (en ? 'zh' : 'en')}>{en ? '中文' : 'EN'}</a>
        <a href={'./?lang=' + (en ? 'en' : 'zh')}>{t('图层实验', 'Layer lab')} ↗</a>
      </header>
      <div className="intro">
        <h1>
          React DOM <span>×</span> Muser
        </h1>
        <p>
          {t(
            '同一份 React 组件，240 个格子。试试每次只改一个格子，再对比全部更新的耗时。',
            'Both sides run the same React component. Try changing one tile at a time, then all 240.'
          )}
        </p>
      </div>
      <div className="control-bar">
        <div id="race-load">
          {t('每步更新', 'Tiles per step')}
          <div>
            {[1, 24, 240].map((load) => (
              <button
                key={load}
                data-load={load}
                aria-pressed={load === options.load}
                onClick={() => change({ load })}
              >
                {load}
              </button>
            ))}
          </div>
        </div>
        <div className="toggles">
          <button
            id="race-cache"
            aria-pressed={options.cache}
            onClick={() => change({ cache: !options.cache })}
          >
            {t('图层缓存', 'Layer cache')}
          </button>
          <button
            id="race-worker"
            aria-pressed={options.worker}
            onClick={() => change({ worker: !options.worker })}
          >
            Worker
          </button>
        </div>
        <div className="transport">
          <button
            id="race-reset"
            onClick={() => change({})}
            title={t('重置', 'Reset')}
            aria-label={t('重置', 'Reset')}
          >
            ↺
          </button>
          <button id="race-step" disabled={!frame || running} onClick={() => trial.current?.step()}>
            {t('单步', 'Step')}
          </button>
          <button
            id="race-play"
            disabled={!frame}
            aria-pressed={running}
            onClick={() => setRunning(!running)}
          >
            {running ? t('暂停', 'Pause') : t('开始', 'Start')}
          </button>
        </div>
      </div>
      {stats.error && <p role="alert">{t('渲染出错，请重置。', 'Render failed. Try Reset.')}</p>}
      <div className="match">
        <article>
          <h2>
            React DOM <small>{t('浏览器原生', 'Native DOM')}</small>
          </h2>
          <div className="board" role="img" aria-label={t('原生 DOM 数字矩阵', 'DOM tile grid')}>
            <div ref={domHost} />
          </div>
          <Latency samples={stats.dom} limit={limit} id="dom" />
          <div className="note">
            {t('每步更新', 'Changed per step')} <b>{options.load} / 240</b> {t('个格子', 'tiles')}
          </div>
        </article>
        <article className="challenger">
          <h2>
            Muser{' '}
            <small data-thread={frame?.thread}>
              {!frame
                ? '…'
                : frame.thread === 'worker'
                ? 'Worker'
                : options.worker
                ? t('已回退至主线程', 'Main thread fallback')
                : t('主线程', 'Main thread')}
            </small>
          </h2>
          <div className="board" role="img" aria-label={t('Muser 数字矩阵', 'Muser tile grid')}>
            <div ref={canvasHost} />
          </div>
          <Latency samples={stats.canvas} limit={limit} id="muser" />
          <div className="note">
            {t('重绘', 'Painted')} <b id="race-painted">{frame?.paints ?? '–'}</b> · {t('复用', 'Reused')}{' '}
            <b id="race-reused">{frame?.reused ?? '–'}</b> / {frame?.nodes ?? '–'} {t('层', 'layers')}
          </div>
        </article>
      </div>
      <div className="summary">
        <div>
          <b id="race-count">{stats.step}</b> {t('步完成', 'steps completed')}
        </div>
        <div>
          {t('最近', 'Last')} {stats.dom.length} {t('步', 'steps')} · {t('两图同刻度', 'Shared scale')} 0–
          {limit.toFixed(2)} ms
        </div>
      </div>
      <p className="help">
        {t(
          '每步交替先后顺序，各自计时。React DOM 从提交请求计到布局读取完成，Muser 计到画布更新完成，包含 Worker 往返。两边都不含屏幕显示延迟。',
          'Each step alternates which side runs first. Timers run from the render request through a DOM layout read or a canvas update, including worker messaging. Both exclude time to display.'
        )}
      </p>
      <details>
        <summary>{t('如何解读结果？', 'How to read the results')}</summary>
        <p>
          {t(
            '两边完成后才请求下一帧。更改配置会重新开始，首次挂载不计入样本。两边均复用未更新的 React 组件。Muser 的图层数还包含 12 个行容器。曲线显示最近 120 步，超过纵轴上限的峰值截顶。',
            'The next frame waits for both sides. Changing settings resets the run. Initial mount is excluded. Both sides memoize tiles. Muser counts the 12 row containers as layers too. Charts show up to 120 steps and clip peaks above the shared scale.'
          )}
        </p>
        <p>
          {t(
            'DOM 绘制由浏览器调度。这里展示的响应时间不能用来推算帧率或主线程占用。需要对比主线程工作时间时，请运行独立基准。',
            'The browser schedules DOM painting. These response times cannot predict frame rate or main-thread cost. For main-thread measurements, run the standalone benchmark.'
          )}
        </p>
        <a href="https://github.com/yamiyang/muser/tree/master/examples/react/bench">
          {t('查看独立基准', 'View the benchmark')} ↗
        </a>
      </details>
    </div>
  );
}
