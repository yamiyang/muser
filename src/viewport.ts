type Size = (width: number, height: number, ratio: number) => void;

function box(canvas: HTMLCanvasElement) {
  const style = canvas.ownerDocument.defaultView?.getComputedStyle(canvas);
  const rect = canvas.getBoundingClientRect();
  const px = (name: string) => parseFloat(style?.getPropertyValue(name) ?? '') || 0;
  const left = px('padding-left') + px('border-left-width');
  const right = px('padding-right') + px('border-right-width');
  const top = px('padding-top') + px('border-top-width');
  const bottom = px('padding-bottom') + px('border-bottom-width');
  const borderBox = style?.boxSizing === 'border-box';
  const width = Math.max(0, style?.width.endsWith('px')
    ? px('width') - (borderBox ? left + right : 0) : rect.width - left - right);
  const height = Math.max(0, style?.height.endsWith('px')
    ? px('height') - (borderBox ? top + bottom : 0) : rect.height - top - bottom);
  return { rect, width, height, left, right, top, bottom };
}

export function contentBounds(canvas: HTMLCanvasElement) {
  const { rect, width, height, left, right, top, bottom } = box(canvas);
  const sx = rect.width / (width + left + right || 1);
  const sy = rect.height / (height + top + bottom || 1);
  return {
    left: rect.left + left * sx,
    top: rect.top + top * sy,
    width: width * sx,
    height: height * sy,
  };
}

/** Follow CSS dimensions and the physical content box without assigning CSS size. */
export function observeCanvasSize(canvas: HTMLCanvasElement, update: Size) {
  const win = canvas.ownerDocument.defaultView;
  if (!win) return () => {};
  let density: MediaQueryList | undefined;
  let disposed = false;
  const measure = (entry?: ResizeObserverEntry) => {
    if (disposed) return;
    const ratio = win.devicePixelRatio || 1;
    const css = entry?.contentRect ?? box(canvas);
    let w = Math.round(css.width * ratio);
    let h = Math.round(css.height * ratio);
    const device = entry?.devicePixelContentBoxSize?.[0];
    if (device) {
      const vertical = !win.getComputedStyle(canvas).writingMode.startsWith('horizontal');
      const dw = vertical ? device.blockSize : device.inlineSize;
      const dh = vertical ? device.inlineSize : device.blockSize;
      // Some browser emulation configurations report host pixels with a page DPR.
      if (Math.abs(dw - css.width * ratio) <= 1 && Math.abs(dh - css.height * ratio) <= 1) {
        w = dw;
        h = dh;
      }
    }
    update(w / ratio, h / ratio, ratio);
  };
  const resize = () => measure();
  const watchDensity = () => {
    density?.removeEventListener('change', watchDensity);
    resize();
    if (!disposed) {
      density = win.matchMedia?.(`(resolution: ${win.devicePixelRatio || 1}dppx)`);
      density?.addEventListener('change', watchDensity, { once: true });
    }
  };
  watchDensity();
  const observer = win.ResizeObserver
    ? new win.ResizeObserver(([entry]) => { if (entry) measure(entry); })
    : undefined;
  if (observer) {
    try {
      const device = win.ResizeObserverEntry &&
        'devicePixelContentBoxSize' in win.ResizeObserverEntry.prototype;
      observer.observe(canvas, { box: device ? 'device-pixel-content-box' : 'content-box' });
    } catch {
      observer.observe(canvas);
    }
  } else win.addEventListener('resize', resize);
  return () => {
    disposed = true;
    density?.removeEventListener('change', watchDensity);
    observer?.disconnect();
    win.removeEventListener('resize', resize);
  };
}
