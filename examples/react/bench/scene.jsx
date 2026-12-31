import { memo, useLayoutEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { Canvas, Text, View, createRoot as createMotmotRoot } from 'motmot-react';
import { width, height, tile, trial } from './trial.mjs';

window.createTrial = (mode, tilesPerStep, grid) => {
  const { rows, columns } = grid;
  const dom = mode === 'dom';
  const worker = mode === 'worker';
  const standalone = mode === 'react-root';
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
    fontFamily: 'monospace',
    fontSize: 13,
    lineHeight: dom ? height + 'px' : height,
  };
  const Tile = memo(function Tile({ index, version }) {
    const { backgroundColor, color, value } = tile(index, version);
    return <Label style={{ ...tileStyle, backgroundColor, color }}>{value}</Label>;
  });
  let resolve, reject;
  const fail = (error) => reject(new Error(String(error)));
  const host = document.getElementById('root');
  const options = {
    width: columns * width,
    height: rows * height,
    pixelRatio: 1,
    worker,
    cache: mode !== 'uncached',
    onError: fail,
    onFallback: fail,
    onFrame: (frame) =>
      frame.thread === (worker ? 'worker' : 'main') ? resolve(frame) : fail('Unexpected renderer'),
  };
  // The live page mounts Motmot directly. Keep the Canvas wrapper as a
  // separate comparison so its outer React DOM root is visible in the data.
  const root = standalone
    ? createMotmotRoot(host.appendChild(document.createElement('canvas')), options)
    : createRoot(host, { onUncaughtError: fail });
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
    if (dom || standalone) return content;
    return <Canvas {...options}>{content}</Canvas>;
  }

  return trial(
    dom,
    grid,
    tilesPerStep,
    (values) =>
      new Promise((ok, bad) => {
        resolve = ok;
        reject = bad;
        root.render(<Grid values={values} />);
      })
  );
};
