import { createNativeGrid } from '../NativeGrid';
import { width, height, tile, trial } from './trial.mjs';

window.createTrial = (mode, tilesPerStep, shape) => {
  const canvas = document.createElement('canvas');
  document.getElementById('root').append(canvas);
  const grid = createNativeGrid(
    canvas,
    { cache: mode !== 'pure-uncached', direct: mode === 'pure', rows: shape.rows, cols: shape.columns },
    { width, height, gap: 0, radius: 0, fontSize: 13, tile }
  );
  return trial(false, shape, tilesPerStep, (values) => grid.render(values));
};
