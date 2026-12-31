// Probe on an isolated page so querying the backend does not create a GL
// context on a measured grid or change how its Canvas 2D root is backed.
export const graphicsFlags = (angle) => (angle ? ['--enable-gpu', '--use-angle=' + angle] : []);

export async function graphics(browser, flags) {
  const probe = await browser.newPage();
  try {
    const session = await browser.newBrowserCDPSession();
    const { gpu } = await session.send('SystemInfo.getInfo');
    await session.detach();
    const renderer = await probe.evaluate(() => {
      const gl = new OffscreenCanvas(1, 1).getContext('webgl2');
      if (!gl) return null;
      const info = gl.getExtension('WEBGL_debug_renderer_info');
      return gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
    });
    return {
      flags,
      renderer,
      canvas: gpu.featureStatus['2d_canvas'],
      compositing: gpu.featureStatus.gpu_compositing,
      webgl: gpu.featureStatus.webgl,
    };
  } finally {
    await probe.close();
  }
}

// Keep the grid and its render loop identical across compositor policies.
export const batchEntry = (resolveDir) => ({
  stdin: {
    resolveDir,
    contents: `export * from '../NativeGrid';
               export { configure2DBatching, get2DBatchStats } from 'motmot/core';`,
  },
});

export const batchOrders = (forced) => [
  ['prior', 'auto', forced],
  ['auto', forced, 'prior'],
  [forced, 'prior', 'auto'],
  [forced, 'auto', 'prior'],
  ['auto', 'prior', forced],
  ['prior', forced, 'auto'],
];

// Playwright installs this function in each measured document. Count actual
// GPU submissions independently of the framework's successful batches.
export function installBatchProbe(nativeComparison) {
  let calls = 0;
  window.firstGlStep = null;
  const api = WebGL2RenderingContext.prototype;
  const methods = ['drawArraysInstanced', 'drawElementsInstanced'];
  if (nativeComparison) methods.push('drawArrays', 'drawElements');
  for (const name of methods) {
    const submit = api[name];
    api[name] = function (...args) {
      if (calls++ === 0) window.firstGlStep = window.gridStep?.() ?? 0;
      return submit.apply(this, args);
    };
  }
  window.snapshot = () => {
    const stats = window.native.get2DBatchStats?.(document.querySelector('canvas'));
    // A frozen bundle can lack the diagnostics export. Its measured GPU
    // calls are still available, but missing upload counts are unknown.
    const missing = stats ? 0 : null;
    return {
      batches: stats?.batches ?? missing,
      instances: stats?.instances ?? missing,
      uploads: stats?.uploads ?? missing,
      draws: stats?.draws ?? missing,
      commands: stats?.commands ?? missing,
      commandDraws: stats?.commandDraws ?? missing,
      fallbacks: stats?.fallbacks ?? missing,
      backoffs: stats?.backoffs ?? missing,
      calls,
    };
  };
}
