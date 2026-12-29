import { memo, useLayoutEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { Canvas, Text, View } from 'muser-react';

const rows = 12,
  columns = 20,
  width = 40,
  height = 32;
const count = rows * columns;
const colors = ['#344462', '#983e23'];
const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));

window.createTrial = (mode, tilesPerStep = 1) => {
  const dom = mode === 'dom';
  const worker = mode === 'worker';
  const Row = dom ? 'div' : View;
  const Label = dom ? 'span' : Text;
  const rowStyle = {
    ...(dom && { display: 'flex' }),
    flexDirection: 'row',
    width: columns * width,
    height,
  };
  const tileStyle = {
    width,
    height,
    textAlign: 'center',
    color: '#ffffff',
    fontFamily: 'monospace',
    fontSize: 13,
    lineHeight: dom ? height + 'px' : height,
  };
  const Tile = memo(function Tile({ index, version }) {
    return (
      <Label style={{ ...tileStyle, backgroundColor: colors[version % 2] }}>
        {String(index + version).padStart(3, '0')}
      </Label>
    );
  });
  let resolve, reject;
  const fail = (error) => reject(new Error(String(error)));
  const root = createRoot(document.getElementById('root'), { onUncaughtError: fail });
  function Grid({ values }) {
    useLayoutEffect(() => {
      if (dom) resolve(null);
    });
    const content = Array.from({ length: rows }, (_, r) => (
      <Row key={r} style={rowStyle}>
        {Array.from({ length: columns }, (_, c) => {
          const index = r * columns + c;
          return <Tile key={index} index={index} version={values[index]} />;
        })}
      </Row>
    ));
    if (dom) return content;
    return (
      <Canvas
        width={columns * width}
        height={rows * height}
        pixelRatio={1}
        worker={worker}
        cache={mode !== 'uncached'}
        onError={fail}
        onFallback={fail}
        onFrame={(frame) =>
          frame.thread === (worker ? 'worker' : 'main') ? resolve(frame) : fail('Unexpected renderer')
        }
      >
        {content}
      </Canvas>
    );
  }

  let values = Array(count).fill(0);
  let step = 0;
  function submit() {
    return new Promise((ok, bad) => {
      resolve = ok;
      reject = bad;
      root.render(<Grid values={values} />);
    });
  }
  async function run(steps) {
    const samples = [];
    let time = await nextFrame();
    for (let n = 0; n < steps; n++) {
      values = values.slice();
      for (let i = 0; i < tilesPerStep; i++) values[(step++ * 73) % count]++;
      const stats = await submit();
      // Only one commit is in flight. Include missed refreshes in the interval.
      const next = await nextFrame();
      samples.push({ interval: next - time, ...stats });
      time = next;
    }
    return samples;
  }

  // Read pixels only after timing. A readback can change how Chromium backs a canvas.
  function verify() {
    const labels = document.querySelectorAll('span');
    const raster = dom
      ? null
      : document
          .querySelector('canvas')
          .getContext('2d')
          .getImageData(0, 0, columns * width, rows * height).data;
    for (let i = 0; i < count; i++) {
      const x = (i % columns) * width;
      const y = Math.floor(i / columns) * height;
      const expected = parseInt(colors[values[i] % 2].slice(1), 16);
      if (dom) {
        const label = labels[i];
        const rect = label.getBoundingClientRect();
        if (
          rect.x !== x ||
          rect.y !== y ||
          rect.width !== width ||
          rect.height !== height ||
          label.textContent !== String(i + values[i]).padStart(3, '0') ||
          label.style.backgroundColor !==
            'rgb(' + [expected >> 16, (expected >> 8) & 255, expected & 255].join(', ') + ')'
        )
          throw new Error('DOM mismatch at tile ' + i);
      } else {
        const pos = ((y + 2) * columns * width + x + 2) * 4;
        if (((raster[pos] << 16) | (raster[pos + 1] << 8) | raster[pos + 2]) !== expected)
          throw new Error('Canvas mismatch at tile ' + i);
      }
    }
  }
  return { count, submit, run, verify };
};
