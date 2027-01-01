import { WebGLRenderer } from 'three';
import { createRoot } from '@react-three/fiber';
import { Container, Fullscreen } from '@react-three/uikit';
import { batch, signal } from '@preact/signals-core';
import { colors, foreground, height, width } from './model.mjs';

// Fullscreen installs uikit's own render subscription. advance() drives
// that subscription, Yoga and Three.js exactly as in an R3F animation loop.
export async function mount(host, { size, cols, rows, dy, w, h, barH, lengths, initial }) {
  const canvas = document.createElement('canvas');
  host.append(canvas);
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: false });
  renderer.localClippingEnabled = true;
  const root = createRoot(canvas);
  await root.configure({
    gl: renderer,
    flat: true,
    dpr: 1,
    frameloop: 'never',
    size: { width, height, top: 0, left: 0 },
  });
  const values = initial.map((v) => ({ color: signal(colors[v]), scale: signal(lengths[v] / (w - 4)) }));
  const screen = { current: null },
    last = { current: null };
  function Board() {
    return (
      <Fullscreen ref={screen} flexDirection="column" alignItems="flex-start">
        {Array.from({ length: rows }, (_, r) => (
          <Container key={r} flexDirection="row" alignItems="flex-start" width={width} height={dy} gap={2}>
            {Array.from({ length: cols }, (_, c) => {
              const i = r * cols + c;
              return (
                <Container
                  key={c}
                  width={w}
                  height={h}
                  flexDirection="column"
                  justifyContent="flex-end"
                  alignItems="flex-start"
                  padding={2}
                  backgroundColor={values[i].color}
                >
                  <Container
                    ref={i === size - 1 ? last : undefined}
                    width={w - 4}
                    height={barH}
                    backgroundColor={foreground}
                    transformOriginX="left"
                    transformScaleX={values[i].scale}
                  />
                </Container>
              );
            })}
          </Container>
        ))}
      </Fullscreen>
    );
  }
  const store = root.render(<Board />);
  let passes = 0;
  function advance() {
    store.getState().advance(performance.now() / 1000);
  }
  // On the first advance the async Yoga module or Fullscreen's pixel size
  // may still be pending. A blank canvas never counts as a completed mount.
  while (true) {
    advance();
    passes++;
    const bounds = screen.current?.size.peek();
    if (
      bounds?.[0] === width &&
      bounds?.[1] === height &&
      last.current?.isVisible.peek() &&
      renderer.info.render.triangles >= size * 4
    )
      break;
    if (passes > 120)
      throw Error(
        'UIKit layout incomplete ' +
          JSON.stringify({ bounds, last: last.current?.size.peek(), draw: renderer.info.render })
      );
    await new Promise(requestAnimationFrame);
  }
  return {
    update(edits) {
      batch(() => {
        for (const [i, value] of edits) {
          values[i].color.value = colors[value];
          values[i].scale.value = lengths[value] / (w - 4);
        }
      });
      advance();
    },
    stats() {
      const gl = renderer.getContext();
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      return {
        cells: values.length,
        passes,
        backend: ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL),
        ...renderer.info.render,
      };
    },
    destroy() {
      root.unmount();
      renderer.dispose();
    },
  };
}
