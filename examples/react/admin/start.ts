import { Model, rowHeight } from './model';
import type { Hit, Mount } from './scene';
import { Screen } from './view';

function exportRows(model: Model) {
  const rows = model.rows;
  const en = model.en,
    sku = model.page === 'inventory';
  const header = sku
    ? en
      ? 'SKU,Product,Category,Warehouse,Price,Stock,Incoming,Threshold,Status'
      : 'SKU,商品,类别,仓库,价格,现货,在途,阈值,状态'
    : en
    ? 'Order,Customer,City,Product,SKU,Date,Quantity,Amount,Channel,Status'
    : '订单号,顾客,城市,商品,SKU,下单时间,数量,实付,渠道,状态';
  const lines = rows.map((r) =>
    (r.kind === 'order'
      ? [r.id, r.customer, r.city, r.product, r.sku, r.date, r.quantity, r.amount, r.channel, r.label]
      : [r.id, r.product, r.category, r.warehouse, r.price, r.stock, r.inbound, r.threshold, r.label]
    )
      .map((s) => '"' + String(s).replaceAll('"', '""') + '"')
      .join(',')
  );
  const a = document.createElement('a');
  a.href = URL.createObjectURL(
    new Blob(['\ufeff' + [header, ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
  );
  a.download = 'Forma-' + model.page + '.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function start(mount: Mount) {
  performance.mark('admin:entry');
  const params = new URL(location.href).searchParams;
  const page = params.get('page');
  const host = document.getElementById('app')!;
  const input = document.getElementById('input') as HTMLInputElement;
  const en = params.get('lang') === 'en';
  document.documentElement.lang = en ? 'en' : 'zh-CN';
  const model = new Model(page === 'orders' || page === 'inventory' ? page : 'overview', en);
  const frameHost = params.has('lab') ? window.frameElement : null;
  function density() {
    const dpr = window.devicePixelRatio || 1;
    if (!frameHost) return dpr;
    // The paired preview scales a desktop iframe down to the panel width.
    // Use enough physical pixels for that panel without allocating a full
    // 3x desktop canvas behind a small phone preview.
    const scale = frameHost.getBoundingClientRect().width / window.innerWidth;
    return Math.min(dpr, Math.max(1, Math.ceil(dpr * scale)));
  }
  let ratio = density();
  const renderer = (width: number, height: number) => {
    host.style.width = width + 'px';
    host.style.height = height + 'px';
    return mount(host, width, height, ratio);
  };
  // A desktop-width layout can inflate innerHeight on mobile after mounting.
  const dimensions = () =>
    [
      Math.max(1180, document.documentElement.clientWidth),
      Math.max(768, document.documentElement.clientHeight),
    ] as const;
  let view = new Screen(model, ...dimensions()),
    out = renderer(view.width, view.height);
  let hits: Hit[] = [],
    busy = false,
    again = false;
  let active = '';
  const get = (id: string) => hits.find((h) => h.id === id);
  const at = (x: number, y: number) => {
    for (let i = hits.length - 1; i >= 0; i--) {
      const h = hits[i];
      if (x >= h.x && x < h.x + h.w && y >= h.y && y < h.y + h.h) return h;
    }
  };
  function done() {
    if (!api.revision) performance.mark('admin:commit');
    api.revision++;
    busy = false;
    window.dispatchEvent(new Event('admin:commit'));
    if (again) {
      again = false;
      draw();
    }
  }
  function draw() {
    if (busy) {
      again = true;
      return;
    }
    busy = true;
    const panels = view.build();
    hits = view.hits();
    out.render(panels, done);
  }
  function act(id: string, mirror = false) {
    if (!mirror && api.mirror?.(id)) return;
    clearScroll();
    if (id.startsWith('day:')) {
      view.chartDay = Number(id.slice(4));
      draw();
      return;
    }
    if (id === 'lab' || id === 'locale') {
      const url = new URL(id === 'lab' ? './' : location.pathname, location.href);
      url.searchParams.set('lang', (id === 'lab' ? en : !en) ? 'en' : 'zh');
      url.searchParams.set('page', model.page);
      location.assign(url.href);
      return;
    }
    if (id === 'export') {
      exportRows(model);
      return;
    }
    if (id === 'focus') {
      const h = get('focus');
      if (!h) return;
      view.searchFocus = true;
      if (input.value !== model.query) input.value = model.query;
      input.style.left = h.x + 36 - window.scrollX + 'px';
      input.style.top = h.y + 8 - window.scrollY + 'px';
      input.setAttribute('aria-label', h.label);
      if (!mirror) {
        input.focus({ preventScroll: true });
        input.setSelectionRange(input.value.length, input.value.length);
      }
      draw();
      return;
    }
    if (!id.startsWith('search:')) {
      view.searchFocus = false;
      if (document.activeElement === input) host.focus({ preventScroll: true });
    } else if (input.value !== id.slice(7)) input.value = id.slice(7);
    view.chartDay = -1;
    if (id.startsWith('quick:')) {
      model.act(id === 'quick:low' ? 'nav:inventory' : 'nav:orders');
      model.act('filter:' + id.slice(6));
    } else model.act(id);
    if (id.startsWith('nav:') || id.startsWith('quick:')) {
      const url = new URL(location.href);
      url.searchParams.set('page', model.page);
      history.replaceState(null, '', url);
    }
    if (model.detail || id === 'close' || id === 'ship' || id === 'restock') active = view.focusId = '';
    draw();
  }
  const api = {
    revision: 0,
    act,
    snapshot: () => model.snapshot(),
    hit: (id: string) => get(id),
    mirror: undefined as undefined | ((id: string) => boolean),
  };
  // Only the interactive lab requests a reload sample. Cold-load
  // measurements run on standalone pages, without the parent or this observer.
  const first = params.has('lab')
    ? new Promise<number>((resolve) => {
        window.addEventListener(
          'admin:commit',
          () =>
            requestAnimationFrame(() => {
              const ch = new MessageChannel();
              ch.port1.onmessage = () => {
                resolve(performance.now());
                ch.port1.close();
                ch.port2.close();
              };
              ch.port2.postMessage(null);
            }),
          { once: true }
        );
      })
    : undefined;
  Object.assign(window, { admin: Object.assign(api, { first }) });
  const point = (e: MouseEvent) => ({ x: e.clientX + window.scrollX, y: e.clientY + window.scrollY });
  function hoverDay(x: number, hit?: Hit) {
    const day = hit?.id === 'chart' ? Math.round(((x - hit.x) * (model.range - 1)) / hit.w) : -1;
    if (day !== view.chartDay) act('day:' + day);
  }
  let frame = 0,
    target: number | undefined;
  const position = () => target ?? model.scrollTop;
  function clearScroll() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    target = undefined;
  }
  // Emit one absolute position per frame for both renderers, including thumb
  // drags. Keep subpixel deltas between frames without blurring row text.
  function moveTo(top: number) {
    target = Math.max(0, Math.min(model.maxScroll, top));
    if (frame || Math.round(target) === model.scrollTop) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const pending = position(),
        pixel = Math.round(pending);
      if (model.page === 'overview' || model.detail || pixel === model.scrollTop) return;
      act('pixel:' + pixel);
      if (model.scrollTop === pixel) target = pending;
    });
  }
  function scrollTo(y: number) {
    const bar = get('scrollbar');
    if (!bar) return;
    const n = model.rows.length;
    const thumb = Math.max(28, Math.round((bar.h * view.pageRows) / n));
    moveTo((model.maxScroll * (y - bar.y - thumb / 2)) / (bar.h - thumb));
  }
  let drag = false;
  host.addEventListener('pointermove', (e) => {
    const { x, y } = point(e);
    if (drag) {
      scrollTo(y);
      return;
    }
    const h = at(x, y);
    host.style.cursor =
      h?.id === 'focus' ? 'text' : h?.id === 'chart' ? 'crosshair' : h ? 'pointer' : 'default';
    hoverDay(x, h);
  });
  host.addEventListener('pointerleave', () => hoverDay(0));
  host.addEventListener('pointerdown', (e) => {
    const { x, y } = point(e);
    if (at(x, y)?.id === 'scrollbar') {
      drag = true;
      host.setPointerCapture(e.pointerId);
      scrollTo(y);
    }
  });
  host.addEventListener('lostpointercapture', () => {
    drag = false;
  });
  host.addEventListener('click', (e) => {
    const { x, y } = point(e);
    const h = at(x, y);
    active = view.focusId = '';
    if (h?.id === 'chart') {
      hoverDay(x, h);
      return;
    }
    if (h?.id === 'scrollbar') return;
    if (h) act(h.id);
    else if (model.detail && x < view.width - 432) act('close');
    else if (view.searchFocus) {
      view.searchFocus = false;
      draw();
    }
  });
  host.addEventListener(
    'wheel',
    (e) => {
      if (
        model.page === 'overview' ||
        model.detail ||
        e.ctrlKey ||
        Math.abs(e.deltaX) > Math.abs(e.deltaY) ||
        point(e).y < view.tableTop
      )
        return;
      // Preserve the existing 48-wheel-unit step for one row.
      const delta = e.deltaY * (e.deltaMode === 0 ? 1 : e.deltaMode === 1 ? 16 : view.height);
      const top = position();
      if (delta < 0 ? top <= 0 : top >= model.maxScroll) return;
      e.preventDefault();
      moveTo(top + (delta * rowHeight) / 48);
    },
    { passive: false }
  );
  let touchY = 0,
    touchX = 0,
    touchingTable = false;
  host.addEventListener(
    'touchstart',
    (e) => {
      touchY = e.touches[0].clientY;
      touchX = e.touches[0].clientX;
      touchingTable = e.touches.length === 1 && touchY + window.scrollY >= view.tableTop;
    },
    { passive: true }
  );
  host.addEventListener(
    'touchmove',
    (e) => {
      const t = e.touches[0],
        dy = touchY - t.clientY,
        top = position();
      if (drag && e.cancelable) e.preventDefault();
      if (
        e.touches.length === 1 &&
        model.page !== 'overview' &&
        !model.detail &&
        touchingTable &&
        !drag &&
        (dy < 0 ? top > 0 : top < model.maxScroll) &&
        Math.abs(dy) > Math.abs(touchX - t.clientX)
      ) {
        e.preventDefault();
        moveTo(top + dy);
      }
      touchY = t.clientY;
      touchX = t.clientX;
    },
    { passive: false }
  );
  input.addEventListener('input', () => act('search:' + input.value));
  window.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (e.key === 'Escape' && model.detail) {
      act('close');
      return;
    }
    if (e.key === 'Tab') {
      const opts = hits.filter((h) => h.id !== 'chart' && h.id !== 'scrollbar');
      const i = opts.findIndex((h) => h.id === active);
      const hit = opts[(i + (e.shiftKey ? (i < 0 ? -2 : -1) : 1) + opts.length) % opts.length];
      if (!hit) return;
      e.preventDefault();
      active = view.focusId = hit.id;
      host.setAttribute('aria-label', hit.label);
      if (hit.id === 'focus') act('focus');
      else {
        host.focus({ preventScroll: true });
        view.searchFocus = false;
        draw();
      }
      return;
    }
    if (document.activeElement === input) {
      if (e.key === 'Escape' || e.key === 'Enter') {
        e.preventDefault();
        host.focus({ preventScroll: true });
        view.searchFocus = false;
        active = view.focusId = '';
        if (e.key === 'Escape') act('search:');
        else draw();
      }
      return;
    }
    if ((e.key === 'Enter' || e.key === ' ') && active) {
      e.preventDefault();
      act(active);
      return;
    }
    if (!model.detail && model.page !== 'overview') {
      const keys: Record<string, string> = {
        ArrowDown: 'scroll:1',
        ArrowUp: 'scroll:-1',
        PageDown: 'scroll:' + view.pageRows,
        PageUp: 'scroll:-' + view.pageRows,
        Home: 'top:0',
        End: 'top:' + model.rows.length,
        '/': 'focus',
      };
      if (keys[e.key]) {
        e.preventDefault();
        act(keys[e.key]);
      }
    }
  });
  let resize = 0;
  function refresh() {
    if (resize) return;
    resize = requestAnimationFrame(() => {
      resize = 0;
      const [width, height] = dimensions();
      const nextRatio = density();
      if (width === view.width && height === view.height && ratio === nextRatio) return;
      clearScroll();
      ratio = nextRatio;
      out.destroy();
      busy = again = false;
      view = new Screen(model, width, height);
      out = renderer(width, height);
      draw();
    });
  }
  window.addEventListener('resize', refresh);
  if (frameHost?.parentElement) {
    const observer = new ResizeObserver(refresh);
    observer.observe(frameHost.parentElement);
    window.addEventListener('pagehide', () => observer.disconnect(), { once: true });
  }
  function watchDensity() {
    const media = matchMedia('(resolution: ' + devicePixelRatio + 'dppx)');
    media.addEventListener(
      'change',
      () => {
        watchDensity();
        refresh();
      },
      { once: true }
    );
  }
  watchDensity();
  draw();
}
