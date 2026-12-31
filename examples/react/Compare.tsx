import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createRoot as domRoot } from 'react-dom/client';
import type { Frame } from 'motmot-react';
import { createNativeGrid, raceTile } from './NativeGrid';
import { grids, labelStyle, type Size } from './GridSpec';
import './compare.css';

const query = new URL(location.href).searchParams;
const en = query.get('lang') !== 'zh';
document.documentElement.lang = en ? 'en' : 'zh-CN';
const t = (zh: string, english: string) => (en ? english : zh);
const sizes = [240, 2400] as const;
const loads = { 240: [1, 24, 240], 2400: [1, 24, 240, 2400] };
const initialSize = query.get('size') === '2400' ? 2400 : 240;
const requestedLoad = Number(query.get('load'));

type Adapter = typeof import('./CanvasAdapter');
type TileProps = { Text?: Adapter['Text'] | 'span'; size: Size; index: number; version: number };
const Tile = memo(function Tile({ Text, size, index, version }: TileProps) {
  const { cols, rows } = grids[size];
  const { backgroundColor, color, value } = raceTile(index, version, cols, rows);
  // The live arena supplies shared geometry in compare.css. The exported
  // grid also runs in standalone benchmarks that do not load that stylesheet.
  if (Text === 'span') return <span style={{ backgroundColor, color }}>{value}</span>;
  const style = { ...labelStyle, backgroundColor, color };
  if (!Text) return <span style={{ ...style, lineHeight: '24px' }}>{value}</span>;
  return <Text style={{ ...style, lineHeight: 24 }}>{value}</Text>;
});

type GridProps = { hosts?: Adapter; size: Size; values: number[]; commit?: () => void; useCSS?: boolean };
export function Grid({ hosts, size, values, commit, useCSS }: GridProps) {
  useLayoutEffect(() => {
    commit?.();
  }, [commit]);
  const Row = hosts?.View ?? 'div';
  const Text = hosts?.Text ?? (useCSS ? 'span' : undefined);
  const { cols, rows, domStyle, rowStyle } = grids[size];
  return Array.from({ length: rows }, (_, row) => (
    <Row key={row} style={hosts ? rowStyle : domStyle}>
      {Array.from({ length: cols }, (_, col) => {
        const index = row * cols + col;
        return <Tile key={index} Text={Text} size={size} index={index} version={values[index]} />;
      })}
    </Row>
  ));
}

type Settings = {
  cache: boolean;
  worker: boolean;
  direct: boolean;
  size: Size;
  load: number;
  resetAt?: number;
};
type Renderer = 'dom' | 'canvas' | 'pure';
type Mount = { wait: number; duration: number };
type Stats = {
  step: number;
  mount: Partial<Record<Renderer, Mount>>;
  firstFrame?: number;
  dom: number[];
  canvas: number[];
  pure: number[];
  frame?: Frame;
  pureFrame?: ReturnType<ReturnType<typeof createNativeGrid>['render']>;
  error?: boolean;
};
const empty = (): Stats => ({ step: 0, mount: {}, dom: [], canvas: [], pure: [] });

// Observe a task after the animation frame used for the three-grid estimate.
function nextTask() {
  return new Promise<number>((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      resolve(performance.now());
      channel.port1.close();
      channel.port2.close();
    };
    channel.port2.postMessage(null);
  });
}

// A rendering opportunity cannot measure GPU completion or physical presentation.
async function afterFrame() {
  await new Promise(requestAnimationFrame);
  return nextTask();
}

// Rotate the first renderer each step and use exactly the same values for all three.
// Do not start another step until every renderer has completed the previous one.
function session(
  domHost: HTMLElement,
  canvasHost: HTMLElement,
  pureHost: HTMLElement,
  conf: Settings,
  report: (stats: Stats) => void
) {
  const { size } = conf;
  const { rows, cols, width, height } = grids[size];
  let live = true,
    ready = false,
    busy = false,
    running = false,
    raf = 0,
    lastReport = 0;
  const history = empty();
  const elements = document.createElement('div');
  const canvas = document.createElement('canvas');
  const pureCanvas = document.createElement('canvas');
  pureCanvas.dataset.race = 'pure';
  if (query.get('root') === 'webgl2') pureCanvas.dataset.motmotRenderer = 'webgl2';
  elements.dataset.race = 'dom';
  canvas.dataset.race = 'motmot';
  elements.style.width = width + 'px';
  elements.style.height = height + 'px';
  domHost.replaceChildren(elements);
  canvasHost.replaceChildren(canvas);
  pureHost.replaceChildren(pureCanvas);
  const scale = () => {
    // Measure all three panels before touching styles. CSS grid widths
    // can be fractional, especially in the three-column desktop layout.
    const domWidth = domHost.getBoundingClientRect().width;
    const canvasWidth = canvasHost.getBoundingClientRect().width;
    const pureWidth = pureHost.getBoundingClientRect().width;
    elements.style.transform = 'scale(' + domWidth / width + ')';
    canvas.style.transform = 'scale(' + canvasWidth / width + ')';
    pureCanvas.style.transform = 'scale(' + pureWidth / width + ')';
    // The 1,800px board usually already exceeds the physical panel width.
    // All tile dimensions and strides are even, so half steps keep direct
    // copies pixel-aligned while covering the entire displayed resolution.
    const visible = Math.max(canvasWidth, pureWidth);
    return Math.max(1, Math.ceil((visible * devicePixelRatio * 2) / width) / 2);
  };
  let pixelRatio = scale(),
    requestedRatio = pixelRatio;
  let values = Array<number>(size).fill(0);
  let resolveCanvas: (f: Frame) => void;
  const fail = () => {
    if (live) {
      live = false;
      report({ ...empty(), error: true });
    }
  };
  const createPure = () =>
    createNativeGrid(pureCanvas, {
      pixelRatio,
      cache: conf.cache,
      direct: conf.direct,
      rows,
      cols,
    });
  let hosts: Adapter;
  const createCanvas = () =>
    hosts.createRoot(canvas, {
      width,
      height,
      pixelRatio,
      worker: conf.worker ? hosts.createWorker : false,
      cache: conf.cache,
      onFrame: (frame) => resolveCanvas(frame),
      onError: fail,
    });
  let pure = createPure();
  const native = domRoot(elements, { onUncaughtError: fail });
  let motmot: ReturnType<typeof createCanvas>;
  let firstStart = 0;
  function begin(key: Renderer) {
    if (ready) return performance.now();
    const start = performance.mark('race:' + key + ':start').startTime;
    if (key === 'dom') firstStart = start;
    return start;
  }
  function finish(key: Renderer, start: number) {
    if (ready || !live) return performance.now() - start;
    const duration = performance.mark('race:' + key + ':commit').startTime - start;
    history.mount[key] = { wait: start - firstStart, duration };
    return duration;
  }
  function sendDOM() {
    return new Promise<number>((done) => {
      const commit = () => {
        // Flush any pending style and layout work before ending the DOM sample.
        elements.getBoundingClientRect();
        done(finish('dom', start));
      };
      const start = begin('dom');
      native.render(<Grid useCSS size={size} values={values} commit={commit} />);
    });
  }
  function sendCanvas() {
    return new Promise<number>((done) => {
      resolveCanvas = (frame) => {
        const ms = finish('canvas', start);
        history.frame = frame;
        done(ms);
      };
      const start = begin('canvas');
      motmot.render(<Grid hosts={hosts} size={size} values={values} />);
    });
  }
  function sendPure() {
    const start = begin('pure');
    history.pureFrame = pure.render(values);
    return finish('pure', start);
  }
  const renderers = [
    ['dom', sendDOM],
    ['canvas', sendCanvas],
    ['pure', sendPure],
  ] as const;
  for (const [key] of renderers) {
    performance.clearMarks('race:' + key + ':start');
    performance.clearMarks('race:' + key + ':commit');
  }
  function publish() {
    lastReport = performance.now();
    report({
      ...history,
      dom: history.dom.slice(),
      canvas: history.canvas.slice(),
      pure: history.pure.slice(),
    });
  }
  // Repaint the current data between samples, even when paused. Wait for
  // the active Worker reply before replacing either renderer.
  async function rescale() {
    busy = true;
    try {
      pure.destroy();
      motmot.unmount();
      pixelRatio = requestedRatio;
      pure = createPure();
      motmot = createCanvas();
      sendPure();
      await sendCanvas();
    } catch (error) {
      console.error(error);
      fail();
    }
    busy = false;
    schedule();
  }
  function resize() {
    requestedRatio = scale();
    schedule();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(domHost);
  observer.observe(canvasHost);
  observer.observe(pureHost);
  let density = matchMedia('(resolution: ' + devicePixelRatio + 'dppx)');
  function densityChanged() {
    density.removeEventListener('change', densityChanged);
    density = matchMedia('(resolution: ' + devicePixelRatio + 'dppx)');
    density.addEventListener('change', densityChanged);
    resize();
  }
  density.addEventListener('change', densityChanged);
  // Yield to touch and wheel scrolling without changing the play button.
  let scrolling = 0;
  function onScroll() {
    if (!running) return;
    cancelAnimationFrame(raf);
    raf = 0;
    clearTimeout(scrolling);
    scrolling = window.setTimeout(() => {
      scrolling = 0;
      schedule();
    }, 120);
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  function schedule() {
    if (!live || !ready || busy) return;
    if (pixelRatio !== requestedRatio) {
      void rescale();
      return;
    }
    if (running && !scrolling && !raf) {
      raf = requestAnimationFrame(() => {
        raf = 0;
        void tick();
      });
    }
  }
  async function mountPrimaryGrids() {
    // Submit the two primary grids in the same rendering opportunity.
    // A timer after layout can publish a half-empty comparison on slow
    // frames. Preserve DOM first, including its layout and timing marks.
    await sendDOM();
    if (live) sendPure();
  }
  async function tick(initial = false) {
    if (!live || busy || (!ready && !initial)) return;
    busy = true;
    const n = history.step;
    if (!initial) {
      values = values.slice();
      for (let i = 0; i < conf.load; i++) {
        values[((n * conf.load + i) * 73) % size]++;
      }
    }
    try {
      if (initial) {
        // Neither first grid depends on the custom reconciler or its Worker.
        const [, adapter] = await Promise.all([mountPrimaryGrids(), import('./CanvasAdapter')]);
        hosts = adapter;
        if (!live) return;
        motmot = createCanvas();
        await sendCanvas();
        if (!live) return;
        const time = await afterFrame();
        if (!live) return;
        history.firstFrame = time - (conf.resetAt ?? 0);
      } else {
        for (let i = 0; i < renderers.length; i++) {
          const [key, render] = renderers[(n + i) % renderers.length];
          const elapsed = await render();
          if (!live) return;
          const samples = history[key];
          samples.push(elapsed);
          if (samples.length > 120) samples.shift();
        }
      }
    } catch (error) {
      console.error(error);
      fail();
      return;
    }
    ready = true;
    busy = false;
    if (!initial) history.step++;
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
      clearTimeout(scrolling);
      window.removeEventListener('scroll', onScroll);
      density.removeEventListener('change', densityChanged);
      observer.disconnect();
      queueMicrotask(() => {
        native.unmount();
        motmot?.unmount();
        pure.destroy();
      });
    },
  };
}

function percentile(samples: number[], p: number) {
  const sorted = samples.slice().sort((a, b) => a - b);
  return sorted[Math.ceil(sorted.length * p) - 1] ?? 0;
}
function FirstCommit({ id, mount }: { id: string; mount?: Mount }) {
  return (
    <div className="first-commit">
      <span>
        {t('首次提交', 'First commit')}{' '}
        <b id={'race-' + id + '-mount'}>{mount?.duration.toFixed(2) ?? '–'}</b> ms
      </span>
      <span>
        {t('排队等待', 'Queue wait')} <b id={'race-' + id + '-wait'}>{mount?.wait.toFixed(2) ?? '–'}</b> ms
      </span>
    </div>
  );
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
        <small>{t('更新中位数', 'Update median')}</small>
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
  const [options, setOptions] = useState<Settings>({
    cache: true,
    worker: false,
    direct: true,
    size: initialSize,
    load: loads[initialSize].includes(requestedLoad) ? requestedLoad : 1,
  });
  const { size } = options;
  const { cols, rows, boardStyle } = grids[size];
  const [stats, setStats] = useState<Stats>(empty);
  const domHost = useRef<HTMLDivElement>(null),
    canvasHost = useRef<HTMLDivElement>(null),
    pureHost = useRef<HTMLDivElement>(null);
  const trial = useRef<ReturnType<typeof session> | null>(null);
  useEffect(() => {
    document.title = t('三种渲染方式同屏对比', 'Three renderers, one grid') + ' · Motmot';
  }, []);
  useLayoutEffect(() => {
    const current = session(domHost.current!, canvasHost.current!, pureHost.current!, options, setStats);
    trial.current = current;
    return () => {
      current.close();
      trial.current = null;
    };
  }, [options]);
  useEffect(() => {
    trial.current?.play(running);
  }, [running, options]);
  const { frame, pureFrame } = stats;
  const limit = Math.max(
    0.1,
    percentile(stats.dom, 0.95) * 1.3,
    percentile(stats.canvas, 0.95) * 1.3,
    percentile(stats.pure, 0.95) * 1.3
  );
  function change(patch: Partial<Settings>) {
    const next = { ...options, ...patch, resetAt: performance.now() };
    if (patch.size || patch.load) {
      // Keep the same edit count across grid sizes where possible.
      next.load = Math.min(next.load, next.size);
      const url = new URL(location.href);
      url.searchParams.set('size', String(next.size));
      url.searchParams.set('load', String(next.load));
      history.replaceState(history.state, '', url);
    }
    setStats(empty());
    setOptions(next);
  }
  return (
    <div className="compare-shell">
      <header>
        <a href={'https://yamiyang.github.io/motmot/?lang=' + (en ? 'en' : 'zh') + '#/docs/react'}>
          <i />
          Motmot
        </a>
        <a href={'./?compare=1&lang=' + (en ? 'zh' : 'en') + '&size=' + size + '&load=' + options.load}>
          {en ? '中文' : 'EN'}
        </a>
        <a href="./trends/">{t('版本趋势', 'Trends')} ↗</a>
        <a href={'./?lang=' + (en ? 'en' : 'zh')}>{t('图层实验', 'Layer lab')} ↗</a>
      </header>
      <div className="intro">
        <h1>
          {t('同一组数据，', 'One grid, ')}
          <span>{t('三种渲染方式', 'three renderers')}</span>
        </h1>
        <p>
          {t(
            `三张网格都显示 ${cols} 列 × ${rows} 行，每一步更新相同的格子。试试每次改 1 个、10%（${
              size / 10
            } 个）或全部 ${size} 个。`,
            `All three ${cols} × ${rows} grids receive the same updates. Try one tile per step, 10% (${
              size / 10
            } tiles), or all ${size}.`
          )}
        </p>
      </div>
      <div className="control-bar">
        <div className="choices" id="race-size" role="group" aria-labelledby="size-label">
          <span id="size-label">{t('格子总数', 'Total tiles')}</span>
          <div>
            {sizes.map((value) => (
              <button
                key={value}
                data-size={value}
                aria-pressed={size === value}
                onClick={() => {
                  if (value !== size) change({ size: value });
                }}
              >
                {value.toLocaleString('en-US')}
              </button>
            ))}
          </div>
        </div>
        <div className="choices" id="race-load" role="group" aria-labelledby="load-label">
          <span id="load-label">{t('每步更新', 'Tiles per step')}</span>
          <div>
            {loads[size].map((load) => (
              <button
                key={load}
                data-load={load}
                aria-pressed={load === options.load}
                onClick={() => change({ load })}
              >
                {load.toLocaleString('en-US')}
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
          <button
            id="race-direct"
            aria-pressed={options.cache && options.direct}
            aria-describedby="race-scope"
            disabled={!options.cache}
            onClick={() => change({ direct: !options.direct })}
          >
            {t('直绘', 'Direct')}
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
      <p className="scope" id="race-scope">
        <a href={'./admin/?lang=' + (en ? 'en' : 'zh')}>{t('对比真实管理端', 'Compare store apps')} ↗</a>
        {' · '}
        {t(
          '两种 Motmot 都可使用图层缓存。Worker 仅用于 React + Motmot。直绘仅用于纯 Motmot，需开启缓存。',
          'Layer cache applies to both Motmot grids. Worker runs only in React + Motmot. Direct rendering is exclusive to Pure Motmot and requires caching.'
        )}
      </p>
      {stats.error && <p role="alert">{t('渲染出错，请重置。', 'Render failed. Try Reset.')}</p>}
      <div className="match">
        <article>
          <h2>
            React DOM <small>{t('浏览器原生', 'Native DOM')}</small>
          </h2>
          <div className="board" role="img" aria-label={t('原生 DOM 数字矩阵', 'DOM tile grid')}>
            <div ref={domHost} style={boardStyle} />
          </div>
          <FirstCommit id="dom" mount={stats.mount.dom} />
          <Latency samples={stats.dom} limit={limit} id="dom" />
          <div className="note">
            {t('每步更新', 'Changed per step')}{' '}
            <b>
              {options.load} / {size}
            </b>{' '}
            {t('个格子', 'tiles')}
          </div>
        </article>
        <article className="pure">
          <h2>
            {t('纯 Motmot', 'Pure Motmot')}
            <small>{t('主线程', 'Main thread')}</small>
          </h2>
          <div className="board" role="img" aria-label={t('纯 Motmot 数字矩阵', 'Pure Motmot tile grid')}>
            <div ref={pureHost} style={boardStyle} />
          </div>
          <FirstCommit id="pure" mount={stats.mount.pure} />
          <Latency samples={stats.pure} limit={limit} id="pure" />
          <div className="note">
            {t('重绘', 'Painted')} <b id="race-pure-painted">{pureFrame?.paints ?? '–'}</b> ·{' '}
            {pureFrame?.direct ? t('跳过', 'Skipped') : t('复用', 'Reused')}{' '}
            <b id="race-pure-reused">{pureFrame?.reused ?? '–'}</b> ·{' '}
            <span>
              {t('直绘', 'Direct')} <b id="race-pure-direct">{pureFrame?.direct ?? 0}</b>
            </span>
          </div>
        </article>
        <article className="challenger">
          <h2>
            React + Motmot{' '}
            <small data-thread={frame?.thread}>
              {!frame
                ? '…'
                : frame.thread === 'worker'
                ? 'Worker'
                : options.worker
                ? t('已回退', 'Fallback')
                : t('主线程', 'Main thread')}
            </small>
          </h2>
          <div className="board" role="img" aria-label={t('Motmot 数字矩阵', 'Motmot tile grid')}>
            <div ref={canvasHost} style={boardStyle} />
          </div>
          <FirstCommit id="motmot" mount={stats.mount.canvas} />
          <Latency samples={stats.canvas} limit={limit} id="motmot" />
          <div className="note">
            {t('重绘', 'Painted')} <b id="race-painted">{frame?.paints ?? '–'}</b> · {t('复用', 'Reused')}{' '}
            <b id="race-reused">{frame?.reused ?? '–'}</b> / {frame?.nodes ?? '–'} {t('层', 'layers')}
          </div>
        </article>
      </div>
      <div className="summary">
        <div id="race-first-frame">
          {options.resetAt === undefined
            ? t('打开页面至三图首帧（估计）', 'Page load to all grids (est.)')
            : t('重置至三图首帧（估计）', 'Reset to all grids (est.)')}{' '}
          <b>{stats.firstFrame?.toFixed(2) ?? '–'}</b> ms
        </div>
        <div>
          <b id="race-count">{stats.step}</b>{' '}
          {t('步完成', stats.step === 1 ? 'step completed' : 'steps completed')}
        </div>
        <div>
          {t('最近', 'Last')} {stats.dom.length} {t('步', stats.dom.length === 1 ? 'step' : 'steps')} ·{' '}
          {t('三图同刻度', 'Shared scale')} 0–
          {limit.toFixed(2)} ms
        </div>
      </div>
      <p className="help">
        {t(
          '首屏依次绘制 React DOM、纯 Motmot 和 React + Motmot。排队从第一张图开始计时，包含等待依赖加载的时间。首次提交只计本图的渲染调用到提交。三图首帧估计包含浏览器的一次绘制机会，实际显示可能更晚。',
          'React DOM commits first, followed by Pure Motmot and then React + Motmot. Queue wait starts with the first grid and includes waiting for dependencies. Each first commit measures its own render call through commit. The estimate includes a rendering opportunity after all three commits. Actual display can be later.'
        )}
      </p>
      <p className="help">
        {t(
          '更新时三方轮流先渲染，分别计时。React DOM 计到布局读取完成，React + Motmot 计到画布更新完成，启用 Worker 时包含消息往返。纯 Motmot 记录同步渲染耗时。',
          'The starting renderer rotates each step. React DOM timing ends after layout is read. React + Motmot includes canvas updates and the worker round trip when enabled. Pure Motmot measures the synchronous render call.'
        )}
      </p>
      <p className="help">
        {t(
          '浏览器计时精度有限，0.00 ms 也可能表示耗时低于可分辨范围。',
          'The browser timer has limited precision. A reading of 0.00 ms can mean an update was too short to measure.'
        )}
      </p>
      <details>
        <summary>{t('如何解读结果？', 'How to read the results')}</summary>
        <p>
          {t(
            `两种 Motmot 首帧都绘制 ${
              size + rows
            } 层，包括 ${rows} 行和 ${size} 个格子。纯 Motmot 开启直绘后，只把有变化的格子贴到画布上，跳过其余图层。直绘数是上一步实际直绘的格子数，已计入重绘数。`,
            `Both Motmot grids start by painting ${
              size + rows
            } layers across ${rows} rows and ${size} tiles. With Direct enabled, Pure Motmot copies changed tiles straight to the canvas and skips the remaining layers. The Direct count shows how many tiles took this path in the last update. They also count toward Painted.`
          )}
        </p>
        <p>
          {t(
            `开启缓存，只改一个格子。纯 Motmot 直绘时重绘 1 层、贴图 1 次。关闭直绘后，格子和所在行都要重绘，再贴回 ${cols} 个格子和 ${rows} 行，共贴图 ${
              cols + rows
            } 次。React + Motmot 在主线程可以只复制两次变化的矩形。`,
            `With caching on, changing a single tile in Pure Motmot takes one repaint and one copy with Direct enabled. Turning it off repaints the tile and its row, then copies ${cols} tiles and ${rows} rows for ${
              cols + rows
            } copies in all. On the main thread, React + Motmot can copy just the changed rectangle twice.`
          )}
        </p>
        <p>
          {t(
            '三方完成后才请求下一帧。更改配置会重新开始，首次挂载不计入更新样本。两种 React 实现都复用未更新的格子组件，纯 Motmot 跳过 React，直接接收同一组数据。曲线显示最近 120 步，超过纵轴上限的峰值截顶。',
            'Each frame waits for all three grids. Settings changes reset the run. Update samples exclude the initial mount. Both React grids use memoized tiles. Pure Motmot takes the same data directly. Charts show up to 120 steps and clip peaks above the shared scale.'
          )}
        </p>
        <p>
          {t(
            '中位数反映典型耗时。P95 表示至少 95% 的样本耗时不超过这个数。不同的合成方式也会影响计时结果。',
            'The median shows a typical update. At least 95% of samples took no longer than the P95 value. Differences in compositing also affect these timings.'
          )}
        </p>
        <p>
          {t(
            'DOM 绘制由浏览器调度。三方的提交和更新耗时都不计入实际显示延迟。这里展示的响应时间不能用来推算帧率或主线程占用。需要对比主线程工作时间时，请运行独立基准。',
            'The browser schedules DOM painting. Commit and update timings exclude time to display. These response times cannot predict frame rate or main-thread cost. For main-thread measurements, run the standalone benchmark.'
          )}
        </p>
        <a href="https://github.com/yamiyang/motmot/tree/master/examples/react/bench">
          {t('查看独立基准', 'View the benchmark')} ↗
        </a>
        {' · '}
        <a href="https://github.com/yamiyang/motmot/blob/master/examples/react/NativeGrid.ts">
          {t('纯 Motmot 源码', 'Pure Motmot source')} ↗
        </a>
      </details>
    </div>
  );
}
