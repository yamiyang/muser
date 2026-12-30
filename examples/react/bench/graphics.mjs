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
